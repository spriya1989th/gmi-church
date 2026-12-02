<?php
// Shared helpers for the GMI members API. Not reachable from the web (see api/.htaccess).
declare(strict_types=1);

const ROLES_STAFF = ['pastor', 'senior_pastor', 'admin', 'super_admin'];
const MAX_UPLOAD = 5 * 1024 * 1024;

// Config and member files live OUTSIDE public_html so a Git deploy never touches them and the web can't fetch them.
function private_dir(): string { return getenv('GMI_PRIVATE_DIR') ?: dirname(rtrim($_SERVER['DOCUMENT_ROOT'], '/')); }
function config_path(): string { return private_dir() . '/gmi-config.php'; }
function files_dir(): string { return private_dir() . '/gmi-member-files'; }

function config(): array {
    static $c = null;
    if ($c === null) { $p = config_path(); $c = is_file($p) ? require $p : []; }
    return $c;
}

function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $c = config();
    if (!$c) out(['error' => 'The members area is not set up yet.'], 503);
    $pdo = new PDO("mysql:host={$c['db_host']};port={$c['db_port']};dbname={$c['db_name']};charset=utf8mb4", $c['db_user'], $c['db_pass'],
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false]);
    return $pdo;
}
function q(string $sql, array $args = []): PDOStatement { $s = db()->prepare($sql); $s->execute($args); return $s; }
function one(string $sql, array $args = []): ?array { $r = q($sql, $args)->fetch(); return $r ?: null; }

function out(array $data, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}
function fail(string $msg, int $status = 400): never { out(['error' => $msg], $status); }

function start_session(): void {
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    session_name('gmi_members');
    session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'secure' => $https, 'httponly' => true, 'samesite' => 'Lax']);
    session_start();
}

/** The signed-in user (with member row) or null. */
function current_user(): ?array {
    if (empty($_SESSION['uid'])) return null;
    return one('SELECT u.id, u.email, u.role, u.member_id FROM users u WHERE u.id = ? AND u.verified_at IS NOT NULL', [$_SESSION['uid']]);
}
function require_user(): array { $u = current_user(); if (!$u) fail('Please sign in again.', 401); return $u; }
function is_staff(array $u): bool { return in_array($u['role'], ROLES_STAFF, true); }
function require_staff(): array { $u = require_user(); if (!is_staff($u)) fail('Only pastors and admins can do this.', 403); return $u; }
/** Members can reach only their own record; staff can reach everyone's. */
function require_member_access(array $u, int $memberId): void {
    if (!is_staff($u) && (int)$u['member_id'] !== $memberId) fail('You can only change your own details.', 403);
}

function norm_email(?string $e): string { return strtolower(trim((string)$e)); }
function valid_email(string $e): bool { return (bool)filter_var($e, FILTER_VALIDATE_EMAIL) && strlen($e) <= 190; }

function new_token(int $userId, string $kind, int $hours): string {
    $t = bin2hex(random_bytes(32));
    q('UPDATE tokens SET used_at = NOW() WHERE user_id = ? AND kind = ? AND used_at IS NULL', [$userId, $kind]);
    q('INSERT INTO tokens (user_id, kind, token_hash, expires_at) VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))', [$userId, $kind, hash('sha256', $t), $hours]);
    return $t;
}
/** Returns the user id for a valid, unused token and marks it used. */
function use_token(string $token, string $kind): ?int {
    $r = one('SELECT id, user_id FROM tokens WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND expires_at > NOW()', [hash('sha256', $token), $kind]);
    if (!$r) return null;
    q('UPDATE tokens SET used_at = NOW() WHERE id = ?', [$r['id']]);
    return (int)$r['user_id'];
}

function send_mail(string $to, string $subject, string $text): bool {
    $c = config();
    if (!empty($c['mail_log_dir'])) { // test mode: write emails to files instead of sending
        @mkdir($c['mail_log_dir'], 0700, true);
        file_put_contents($c['mail_log_dir'] . '/' . microtime(true) . '.txt', "To: $to\nSubject: $subject\n\n$text");
        return true;
    }
    $from = $c['mail_from'] ?? 'no-reply@gmi-church.org';
    $headers = "From: Grace Ministries International <$from>\r\nReply-To: $from\r\nContent-Type: text/plain; charset=UTF-8\r\nMIME-Version: 1.0";
    return mail($to, '=?UTF-8?B?' . base64_encode($subject) . '?=', $text, $headers, '-f' . $from);
}
// Links in emails always use the configured address, never the request's Host header (which a visitor can fake).
function portal_link(string $fragment): string { return rtrim(config()['site_url'], '/') . '/login.html#' . $fragment; }

function too_many_attempts(string $email): bool {
    q('DELETE FROM login_attempts WHERE at < DATE_SUB(NOW(), INTERVAL 1 DAY)');
    $n = one('SELECT COUNT(*) n FROM login_attempts WHERE (email = ? OR ip = ?) AND at > DATE_SUB(NOW(), INTERVAL 15 MINUTE)', [$email, client_ip()])['n'];
    return (int)$n >= 8;
}
function note_attempt(string $email): void { q('INSERT INTO login_attempts (email, ip) VALUES (?, ?)', [$email, client_ip()]); }
function client_ip(): string { return substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45); }

const SCHEMA = <<<'SQL'
CREATE TABLE IF NOT EXISTS members (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  full_name VARCHAR(200) NOT NULL,
  date_of_birth DATE NULL,
  gender ENUM('Male','Female') NULL,
  marital_status ENUM('Single','Married','Widowed','Other') NULL,
  address TEXT NULL,
  home_location ENUM('Bethel','Fahaheel','NECK, Kuwait City') NULL,
  phone_callback VARCHAR(40) NULL,
  whatsapp VARCHAR(40) NULL,
  photo_path VARCHAR(255) NULL,
  baptism_date DATE NULL,
  baptism_church VARCHAR(200) NULL,
  baptism_pastor VARCHAR(200) NULL,
  baptism_country VARCHAR(100) NULL,
  baptism_cert_path VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  member_id INT UNSIGNED NOT NULL UNIQUE,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('member','pastor','senior_pastor','admin','super_admin') NOT NULL DEFAULT 'member',
  verified_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS tokens (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  kind ENUM('verify','reset') NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  INDEX (token_hash),
  CONSTRAINT fk_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS family_members (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  member_id INT UNSIGNED NOT NULL,
  full_name VARCHAR(200) NOT NULL,
  relationship ENUM('Spouse','Son','Daughter','Father','Mother','Brother','Sister','Other') NOT NULL,
  date_of_birth DATE NULL,
  phone VARCHAR(40) NULL,
  is_baptized TINYINT(1) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (member_id),
  CONSTRAINT fk_family_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS login_attempts (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  ip VARCHAR(45) NOT NULL,
  at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (email), INDEX (ip), INDEX (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SQL;
