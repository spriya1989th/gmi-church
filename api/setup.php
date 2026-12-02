<?php
// One-time setup for the members area on Hostinger. Works only while no config file exists.
// Only someone who knows the MySQL password from hPanel can finish it, because it must connect to the local database.
declare(strict_types=1);
require __DIR__ . '/lib.php';
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

$done = is_file(config_path());
$error = ''; $ok = false;
$v = fn(string $k, string $d = '') => htmlspecialchars((string)($_POST[$k] ?? $d), ENT_QUOTES);

if (!$done && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $c = [
        'db_host' => '127.0.0.1', 'db_port' => (int)($_POST['db_port'] ?? 3306),
        'db_name' => trim($_POST['db_name'] ?? ''), 'db_user' => trim($_POST['db_user'] ?? ''), 'db_pass' => (string)($_POST['db_pass'] ?? ''),
        'site_url' => rtrim(trim($_POST['site_url'] ?? ''), '/'),
        'mail_from' => trim($_POST['mail_from'] ?? ''),
    ];
    $name = trim($_POST['admin_name'] ?? ''); $email = norm_email($_POST['admin_email'] ?? ''); $pw = (string)($_POST['admin_password'] ?? '');
    if (getenv('GMI_MAIL_LOG_DIR')) $c['mail_log_dir'] = getenv('GMI_MAIL_LOG_DIR'); // tests only
    try {
        if (!$c['db_name'] || !$c['db_user']) throw new RuntimeException('Please fill in the database name and user.');
        if (!preg_match('#^https://[a-z0-9.-]+$#i', $c['site_url']) && !getenv('GMI_MAIL_LOG_DIR')) throw new RuntimeException('The website address must start with https://');
        if (!valid_email($c['mail_from'])) throw new RuntimeException('Please enter the email address that sends the members area emails.');
        if ($name === '' || !valid_email($email) || strlen($pw) < 10) throw new RuntimeException('Please enter your name, email and a password of at least 10 characters.');
        try {
            $pdo = new PDO("mysql:host={$c['db_host']};port={$c['db_port']};dbname={$c['db_name']};charset=utf8mb4", $c['db_user'], $c['db_pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        } catch (PDOException $e) { throw new RuntimeException('Could not connect to the database. Check the database name, user and password in hPanel.'); }
        foreach (array_filter(array_map('trim', explode(';', SCHEMA))) as $sql) $pdo->exec($sql);
        $pdo->beginTransaction();
        $pdo->prepare('INSERT INTO members (email, full_name) VALUES (?, ?) ON DUPLICATE KEY UPDATE full_name = VALUES(full_name)')->execute([$email, $name]);
        $mid = (int)$pdo->query('SELECT id FROM members WHERE email = ' . $pdo->quote($email))->fetchColumn();
        $pdo->prepare("INSERT INTO users (member_id, email, password_hash, role, verified_at) VALUES (?, ?, ?, 'super_admin', NOW())
                       ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), role = 'super_admin', verified_at = NOW()")
            ->execute([$mid, $email, password_hash($pw, PASSWORD_DEFAULT)]);
        $pdo->commit();
        @mkdir(files_dir(), 0700, true);
        $php = "<?php\n// GMI members area settings. Keep this file private: it holds the database password.\nreturn " . var_export($c, true) . ";\n";
        if (file_put_contents(config_path(), $php, LOCK_EX) === false) throw new RuntimeException('Could not save the settings file. Check folder permissions.');
        @chmod(config_path(), 0600);
        $ok = true; $done = true;
    } catch (Throwable $e) {
        $error = $e instanceof RuntimeException ? $e->getMessage() : 'Setup failed: ' . $e->getMessage();
    }
}
$host = htmlspecialchars($_SERVER['HTTP_HOST'] ?? 'gmi-church.org', ENT_QUOTES);
?><!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Members area setup · GMI</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;background:#f4ede1;color:#14233d;margin:0;padding:32px 16px}
main{max-width:560px;margin:0 auto;background:#fff;border-radius:18px;padding:28px}
h1{margin:0 0 6px;font-size:1.5rem}fieldset{border:0;padding:0;margin:20px 0 0;display:grid;gap:12px}legend{font-weight:700;margin-bottom:8px}
label{display:grid;gap:4px;font-weight:600;font-size:.9rem}input{font:inherit;padding:11px 12px;border:1.5px solid #c9cfd8;border-radius:10px}
button{margin-top:22px;font:inherit;font-weight:700;background:#14294a;color:#fff;border:0;border-radius:999px;padding:13px 22px;cursor:pointer}
.err{background:#fdecea;color:#8a1c12;padding:12px;border-radius:10px}.ok{background:#e3f1e8;color:#1f5e3b;padding:12px;border-radius:10px}small{color:#5c6675;font-weight:400}
</style></head><body><main>
<h1>Members area setup</h1>
<?php if ($ok): ?>
  <p class="ok">Setup is complete. You're the super admin. <a href="/login.html">Go to the members area and sign in</a>.</p>
<?php elseif ($done): ?>
  <p>The members area is already set up. <a href="/login.html">Go to the members area</a>.</p>
<?php else: ?>
  <p>Do this once. First create a MySQL database in hPanel (Websites → Manage → Databases), then fill in its details here.</p>
  <?php if ($error): ?><p class="err"><?= htmlspecialchars($error) ?></p><?php endif; ?>
  <form method="post" autocomplete="off">
    <fieldset><legend>Database (from hPanel)</legend>
      <label>Database name<input name="db_name" required value="<?= $v('db_name') ?>" placeholder="u123456789_members"></label>
      <label>Database user<input name="db_user" required value="<?= $v('db_user') ?>" placeholder="u123456789_members"></label>
      <label>Database password<input name="db_pass" type="password" required></label>
      <input type="hidden" name="db_port" value="<?= $v('db_port', '3306') ?>">
    </fieldset>
    <fieldset><legend>Website</legend>
      <label>Website address <small>(used in emailed links)</small><input name="site_url" required value="<?= $v('site_url', 'https://' . $host) ?>"></label>
      <label>Email that sends confirmation and reset emails <small>(a mailbox on this domain, e.g. no-reply@gmi-church.org)</small><input name="mail_from" type="email" required value="<?= $v('mail_from', 'no-reply@gmi-church.org') ?>"></label>
    </fieldset>
    <fieldset><legend>You (the super admin)</legend>
      <label>Your full name<input name="admin_name" required value="<?= $v('admin_name') ?>"></label>
      <label>Your email<input name="admin_email" type="email" required value="<?= $v('admin_email') ?>"></label>
      <label>Your password <small>(at least 10 characters)</small><input name="admin_password" type="password" required minlength="10"></label>
    </fieldset>
    <button type="submit">Set up the members area</button>
  </form>
<?php endif; ?>
</main></body></html>
