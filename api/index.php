<?php
// GMI members API. One endpoint: POST api/?action=... (JSON or multipart), GET api/?action=file for photos/certificates.
declare(strict_types=1);
require __DIR__ . '/lib.php';

header('X-Content-Type-Options: nosniff');
start_session();
$action = (string)($_GET['action'] ?? '');

// Every state-changing call must carry this header. Browsers won't send it cross-site without CORS, which we never allow.
if ($_SERVER['REQUEST_METHOD'] !== 'GET' && ($_SERVER['HTTP_X_GMI'] ?? '') !== '1') fail('Bad request.', 400);
$in = [];
if (str_starts_with((string)($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json')) $in = json_decode((string)file_get_contents('php://input'), true) ?: [];
else $in = $_POST;
function arg(string $k): string { global $in; return trim((string)($in[$k] ?? '')); }

const MEMBER_FIELDS = ['full_name', 'date_of_birth', 'gender', 'marital_status', 'address', 'home_location', 'phone_callback', 'whatsapp',
    'baptism_date', 'baptism_church', 'baptism_pastor', 'baptism_country'];
const ENUMS = ['gender' => ['Male', 'Female'], 'marital_status' => ['Single', 'Married', 'Widowed', 'Other'], 'home_location' => ['Bethel', 'Fahaheel', 'NECK, Kuwait City']];
const RELATIONSHIPS = ['Spouse', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister', 'Other'];

function clean_field(string $k, $v): ?string {
    $v = $v === null ? '' : trim((string)$v);
    if ($v === '') { if ($k === 'full_name') fail('Please enter a name.'); return null; }
    if (isset(ENUMS[$k]) && !in_array($v, ENUMS[$k], true)) fail("That $k isn't one of the choices.");
    if (str_ends_with($k, 'date') || $k === 'date_of_birth') { $d = DateTime::createFromFormat('!Y-m-d', $v); if (!$d || $d->format('Y-m-d') !== $v) fail('Please enter a valid date.'); }
    return mb_substr($v, 0, $k === 'address' ? 1000 : 200);
}
function get_member(int $id): array { $m = one('SELECT * FROM members WHERE id = ?', [$id]); if (!$m) fail('Member not found.', 404); return $m; }
function login_user(int $uid): void { session_regenerate_id(true); $_SESSION['uid'] = $uid; }
function remove_member_file(?string $rel): void { if ($rel && !str_contains($rel, '..')) @unlink(files_dir() . '/' . $rel); }

try {
switch ($action) {

case 'signup': {
    $email = norm_email(arg('email')); $pw = (string)($in['password'] ?? '');
    if (!valid_email($email)) fail('Please enter a valid email address.');
    if (strlen($pw) < 8) fail('Please choose a password with at least 8 characters.');
    $m = one('SELECT id FROM members WHERE email = ?', [$email]);
    if (!$m) fail('EMAIL_NOT_IN_CRM');
    $u = one('SELECT id, verified_at FROM users WHERE member_id = ?', [$m['id']]);
    if ($u && $u['verified_at']) fail('You already have a password. Sign in, or use "Forgot password".');
    $hash = password_hash($pw, PASSWORD_DEFAULT);
    if ($u) { q('UPDATE users SET password_hash = ?, email = ? WHERE id = ?', [$hash, $email, $u['id']]); $uid = (int)$u['id']; }
    else { q('INSERT INTO users (member_id, email, password_hash) VALUES (?, ?, ?)', [$m['id'], $email, $hash]); $uid = (int)db()->lastInsertId(); }
    $t = new_token($uid, 'verify', 48);
    send_mail($email, 'Confirm your GMI members account', "Hello,\n\nPlease confirm your email to finish setting up your Grace Ministries International members account:\n\n" . portal_link('verify=' . $t) . "\n\nThe link works once and expires in 48 hours. If you didn't ask for this, you can ignore this email.\n\nGrace Ministries International");
    out(['ok' => true]);
}

case 'verify': {
    $uid = use_token(arg('token'), 'verify');
    if (!$uid) fail('That link has expired or was already used. Please sign in, or create your password again.');
    q('UPDATE users SET verified_at = COALESCE(verified_at, NOW()) WHERE id = ?', [$uid]);
    login_user($uid);
    out(['ok' => true]);
}

case 'login': {
    $email = norm_email(arg('email')); $pw = (string)($in['password'] ?? '');
    if (too_many_attempts($email)) fail('Too many attempts. Please wait 15 minutes and try again.', 429);
    $u = one('SELECT id, password_hash, verified_at FROM users WHERE email = ?', [$email]);
    if (!$u || !password_verify($pw, $u['password_hash'])) { note_attempt($email); fail('Invalid login credentials', 401); }
    if (!$u['verified_at']) fail('Email not confirmed', 403);
    if (password_needs_rehash($u['password_hash'], PASSWORD_DEFAULT)) q('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($pw, PASSWORD_DEFAULT), $u['id']]);
    login_user((int)$u['id']);
    out(['ok' => true]);
}

case 'logout': { $_SESSION = []; session_destroy(); out(['ok' => true]); }

case 'forgot': {
    $email = norm_email(arg('email'));
    $u = valid_email($email) ? one('SELECT id FROM users WHERE email = ?', [$email]) : null;
    if ($u && !too_many_attempts($email)) {
        note_attempt($email); // also limits how often reset emails can be triggered
        $t = new_token((int)$u['id'], 'reset', 2);
        send_mail($email, 'Set a new password for the GMI members area', "Hello,\n\nUse this link to set a new password for your Grace Ministries International members account:\n\n" . portal_link('reset=' . $t) . "\n\nThe link works once and expires in 2 hours. If you didn't ask for this, you can ignore this email.\n\nGrace Ministries International");
    }
    out(['ok' => true]); // same answer either way, so the page doesn't reveal who has an account
}

case 'reset': {
    $pw = (string)($in['password'] ?? '');
    if (strlen($pw) < 8) fail('Please choose a password with at least 8 characters.');
    $uid = use_token(arg('token'), 'reset');
    if (!$uid) fail('That link has expired or was already used. Please use "Forgot password" again.');
    q('UPDATE users SET password_hash = ?, verified_at = COALESCE(verified_at, NOW()) WHERE id = ?', [password_hash($pw, PASSWORD_DEFAULT), $uid]);
    login_user($uid);
    out(['ok' => true]);
}

case 'me': {
    $u = current_user();
    if (!$u) out(['user' => null]);
    out(['user' => ['email' => $u['email'], 'role' => $u['role']], 'staff' => is_staff($u), 'member' => one('SELECT * FROM members WHERE id = ?', [$u['member_id']])]);
}

case 'member_update': {
    $u = require_user(); $id = (int)arg('id'); require_member_access($u, $id); get_member($id);
    $f = $in['fields'] ?? []; if (!is_array($f)) fail('Bad request.');
    $set = []; $vals = [];
    foreach ($f as $k => $v) {
        if ($k === 'email') {
            if (!is_staff($u)) continue; // members can't change the email they sign in with
            $e = norm_email((string)$v); if (!valid_email($e)) fail('Please enter a valid email address.');
            if (one('SELECT id FROM members WHERE email = ? AND id <> ?', [$e, $id])) fail('Another member already uses this email.');
            $set[] = 'email = ?'; $vals[] = $e;
            q('UPDATE users SET email = ? WHERE member_id = ?', [$e, $id]);
            continue;
        }
        if (!in_array($k, MEMBER_FIELDS, true)) continue;
        $set[] = "`$k` = ?"; $vals[] = clean_field($k, $v);
    }
    if ($set) { $vals[] = $id; q('UPDATE members SET ' . implode(', ', $set) . ' WHERE id = ?', $vals); }
    out(['member' => get_member($id)]);
}

case 'family_list': {
    $u = require_user(); $id = (int)($in['member_id'] ?? $_GET['member_id'] ?? 0); require_member_access($u, $id);
    out(['family' => q('SELECT * FROM family_members WHERE member_id = ? ORDER BY created_at, id', [$id])->fetchAll()]);
}

case 'family_save': {
    $u = require_user(); $memberId = (int)arg('member_id'); require_member_access($u, $memberId); get_member($memberId);
    $name = mb_substr(arg('full_name'), 0, 200); $rel = arg('relationship');
    if ($name === '' || !in_array($rel, RELATIONSHIPS, true)) fail('Please add a name and relationship.');
    $dob = arg('date_of_birth') === '' ? null : clean_field('date_of_birth', arg('date_of_birth'));
    $phone = arg('phone') === '' ? null : mb_substr(arg('phone'), 0, 40);
    $b = $in['is_baptized'] ?? null; $bap = $b === null || $b === '' ? null : (int)(bool)$b;
    $fid = (int)arg('id');
    if ($fid) {
        q('UPDATE family_members SET full_name = ?, relationship = ?, date_of_birth = ?, phone = ?, is_baptized = ? WHERE id = ? AND member_id = ?', [$name, $rel, $dob, $phone, $bap, $fid, $memberId])->rowCount();
    } else {
        q('INSERT INTO family_members (member_id, full_name, relationship, date_of_birth, phone, is_baptized) VALUES (?, ?, ?, ?, ?, ?)', [$memberId, $name, $rel, $dob, $phone, $bap]);
    }
    out(['ok' => true]);
}

case 'family_delete': {
    $u = require_user(); $f = one('SELECT member_id FROM family_members WHERE id = ?', [(int)arg('id')]);
    if (!$f) fail('Not found.', 404);
    require_member_access($u, (int)$f['member_id']);
    q('DELETE FROM family_members WHERE id = ?', [(int)arg('id')]);
    out(['ok' => true]);
}

case 'upload': {
    $u = require_user(); $id = (int)arg('member_id'); require_member_access($u, $id); $m = get_member($id);
    $kind = arg('kind'); if (!in_array($kind, ['photo', 'cert'], true)) fail('Bad request.');
    $file = $_FILES['file'] ?? null;
    if (!$file || $file['error'] === UPLOAD_ERR_INI_SIZE || $file['error'] === UPLOAD_ERR_FORM_SIZE || ($file['size'] ?? 0) > MAX_UPLOAD) fail('Payload too large');
    if ($file['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'])) fail('The upload did not finish. Please try again.');
    $types = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'] + ($kind === 'cert' ? ['application/pdf' => 'pdf'] : []);
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
    if (!isset($types[$mime])) fail('mime type not supported');
    $dir = files_dir() . "/$id"; if (!is_dir($dir) && !mkdir($dir, 0700, true)) fail('Could not save the file.', 500);
    $rel = "$id/" . ($kind === 'photo' ? 'photo' : 'baptism-certificate') . '-' . bin2hex(random_bytes(6)) . '.' . $types[$mime];
    if (!move_uploaded_file($file['tmp_name'], files_dir() . '/' . $rel)) fail('Could not save the file.', 500);
    $col = $kind === 'photo' ? 'photo_path' : 'baptism_cert_path';
    q("UPDATE members SET `$col` = ? WHERE id = ?", [$rel, $id]);
    remove_member_file($m[$col]);
    out(['member' => get_member($id)]);
}

case 'file_remove': {
    $u = require_user(); $id = (int)arg('member_id'); require_member_access($u, $id); $m = get_member($id);
    $col = arg('kind') === 'photo' ? 'photo_path' : 'baptism_cert_path';
    q("UPDATE members SET `$col` = NULL WHERE id = ?", [$id]);
    remove_member_file($m[$col]);
    out(['member' => get_member($id)]);
}

case 'file': { // GET: stream a member's photo or certificate to someone allowed to see it
    $u = require_user(); $id = (int)($_GET['member_id'] ?? 0); require_member_access($u, $id); $m = get_member($id);
    $rel = ($_GET['kind'] ?? '') === 'photo' ? $m['photo_path'] : $m['baptism_cert_path'];
    $path = $rel ? files_dir() . '/' . $rel : '';
    if (!$rel || str_contains($rel, '..') || !is_file($path)) { http_response_code(404); exit; }
    header('Content-Type: ' . (new finfo(FILEINFO_MIME_TYPE))->file($path));
    header('Content-Length: ' . filesize($path));
    header('Content-Disposition: inline; filename="' . basename($path) . '"');
    header('Cache-Control: private, max-age=600');
    readfile($path);
    exit;
}

case 'members_list': {
    require_staff();
    $rows = q('SELECT m.*, (u.verified_at IS NOT NULL) AS signed_up, u.role, (SELECT COUNT(*) FROM family_members f WHERE f.member_id = m.id) AS family_count
               FROM members m LEFT JOIN users u ON u.member_id = m.id ORDER BY m.full_name')->fetchAll();
    foreach ($rows as &$r) { $r['signed_up'] = (bool)$r['signed_up']; $r['family_count'] = (int)$r['family_count']; }
    out(['members' => $rows]);
}

case 'member_add': {
    require_staff();
    $e = norm_email(arg('email')); $name = mb_substr(arg('full_name'), 0, 200);
    if ($name === '' || !valid_email($e)) fail('Please enter a name and a valid email.');
    if (one('SELECT id FROM members WHERE email = ?', [$e])) fail('A member with this email already exists.');
    $loc = arg('home_location') === '' ? null : clean_field('home_location', arg('home_location'));
    $wa = arg('whatsapp') === '' ? null : mb_substr(arg('whatsapp'), 0, 40);
    q('INSERT INTO members (email, full_name, home_location, whatsapp) VALUES (?, ?, ?, ?)', [$e, $name, $loc, $wa]);
    out(['member' => get_member((int)db()->lastInsertId())]);
}

case 'member_delete': {
    $u = require_staff(); $id = (int)arg('id'); $m = get_member($id);
    if ((int)$u['member_id'] === $id) fail('You can\'t remove your own record.');
    q('DELETE FROM members WHERE id = ?', [$id]);
    remove_member_file($m['photo_path']); remove_member_file($m['baptism_cert_path']); @rmdir(files_dir() . "/$id");
    out(['ok' => true]);
}

case 'set_role': {
    $u = require_user(); if ($u['role'] !== 'super_admin') fail('Only the super admin can change roles.', 403);
    $id = (int)arg('member_id'); $role = arg('role');
    if (!in_array($role, ['member', 'pastor', 'senior_pastor', 'admin', 'super_admin'], true)) fail('Unknown role.');
    if ((int)$u['member_id'] === $id) fail('You can\'t change your own role.');
    if (!one('SELECT id FROM users WHERE member_id = ?', [$id])) fail('This member hasn\'t created a password yet. Roles can be given once they have.');
    q('UPDATE users SET role = ? WHERE member_id = ?', [$role, $id]);
    out(['ok' => true]);
}

default: fail('Unknown action.', 404);
}
} catch (PDOException $e) {
    error_log('GMI members API: ' . $e->getMessage());
    fail('Something went wrong on the server. Please try again.', 500);
}
