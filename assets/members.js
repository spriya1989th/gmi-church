/* GMI Members area: sign in, self-care profile, and the pastors' dashboard.
   Talks to the members API on the church's Hostinger hosting (api/, MySQL).
   Access rules live on the server: members can only read and change their own record,
   pastors and admins can see everyone. Nothing in this file can widen that. */
(function () {
  'use strict';

  var API = 'api/';
  var OFFICE_WA = 'https://wa.me/96555638119';
  var MAX_MB = 5;

  var root = document.getElementById('portal');
  if (!root) return;
  var here = location.origin + location.pathname;

  var state = { role: null, staff: false, me: null, all: [], resetToken: null };

  // One call to the server. Resolves with its JSON, or rejects with its error message.
  function api(action, body, isForm) {
    return fetch(API + '?action=' + action, {
      method: 'POST', credentials: 'same-origin',
      headers: isForm ? { 'X-GMI': '1' } : { 'X-GMI': '1', 'Content-Type': 'application/json' },
      body: isForm ? body : JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return { error: 'The members area isn\u2019t available right now (' + r.status + ').' }; }).then(function (d) {
        if (d.error) { var e = new Error(d.error); e.status = r.status; throw e; }
        return d;
      });
    });
  }
  function fileUrl(m, kind) {
    var p = kind === 'photo' ? m.photo_path : m.baptism_cert_path;
    return p ? API + '?action=file&member_id=' + m.id + '&kind=' + kind + '&v=' + encodeURIComponent(p) : null;
  }

  // ---------- small helpers ----------
  function $(sel, el) { return (el || root).querySelector(sel); }
  function $$(sel, el) { return Array.prototype.slice.call((el || root).querySelectorAll(sel)); }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function val(v) { v = (v == null ? '' : String(v)).trim(); return v === '' ? null : v; }
  function fmtDate(d) {
    if (!d) return '';
    var p = String(d).split('-'); var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return p.length === 3 ? (+p[2]) + ' ' + M[+p[1] - 1] + ' ' + p[0] : d;
  }
  function initials(name) { return String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0].toUpperCase(); }).join(''); }
  function waLink(n) { var d = String(n || '').replace(/[^\d]/g, ''); return d ? 'https://wa.me/' + d : ''; }
  function busy(btn, on, label) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = label || 'Please wait…'; btn.disabled = true; }
    else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
  }
  function toast(msg, kind) {
    var t = document.getElementById('portal-toast');
    t.textContent = msg; t.className = 'p-toast show ' + (kind || 'ok');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.className = 'p-toast'; }, 3800);
  }
  function friendlyError(err) {
    var m = (err && (err.message || err.error_description || err)) + '';
    if (/EMAIL_NOT_IN_CRM/.test(m)) return 'We couldn’t find this email in the church records. Please use the email address you gave the church, or message the church office.';
    if (/invalid login credentials/i.test(m)) return 'That email and password don’t match. Check them and try again, or use “Forgot password”.';
    if (/email not confirmed/i.test(m)) return 'Please confirm your email first. Open the email we sent you and tap the link.';
    if (/password should be at least|weak/i.test(m)) return 'Please choose a longer password: at least 8 characters.';
    if (/rate limit|too many/i.test(m)) return 'Too many attempts. Please wait a few minutes and try again.';
    if (/failed to fetch|network/i.test(m)) return 'We can’t reach the church system right now. Check your internet connection and try again.';
    if (/payload too large|exceeded the maximum/i.test(m)) return 'That file is too large. Please choose one under ' + MAX_MB + ' MB.';
    if (/mime type|not supported/i.test(m)) return 'That file type isn’t supported. Please use a JPG, PNG or PDF.';
    return m; // the server already sends plain-English messages
  }
  function msg(view, text, kind) {
    var el = $('[data-view="' + view + '"] .p-msg');
    if (!el) return;
    el.textContent = text || ''; el.className = 'p-msg' + (text ? ' show ' + (kind || 'err') : '');
  }

  // ---------- views ----------
  function show(view) {
    $$('[data-view]').forEach(function (v) { v.hidden = v.getAttribute('data-view') !== view; });
    root.setAttribute('data-state', view);
    var focus = $('[data-view="' + view + '"] input:not([type=hidden]), [data-view="' + view + '"] h2');
    if (focus && view !== 'app') setTimeout(function () { try { focus.focus({ preventScroll: true }); } catch (e) {} }, 30);
  }

  // sign in
  $('#f-signin').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, btn = $('button[type=submit]', f); msg('signin', '');
    busy(btn, true, 'Signing in…');
    api('login', { email: f.email.value.trim().toLowerCase(), password: f.password.value })
      .then(function () { busy(btn, false); f.reset(); loadApp(); })
      .catch(function (err) { busy(btn, false); msg('signin', friendlyError(err)); });
  });

  // first time: create password
  $('#f-signup').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, btn = $('button[type=submit]', f); msg('signup', '');
    if (f.password.value.length < 8) return msg('signup', 'Please choose a password with at least 8 characters.');
    if (f.password.value !== f.password2.value) return msg('signup', 'The two passwords don’t match.');
    busy(btn, true, 'Creating…');
    var email = f.email.value.trim().toLowerCase();
    api('signup', { email: email, password: f.password.value }).then(function () {
      busy(btn, false); f.reset();
      $('#sent-to').textContent = email;
      $('#sent-what').textContent = 'confirm your email address. After that you can sign in with your new password.';
      show('sent');
    }).catch(function (err) { busy(btn, false); msg('signup', friendlyError(err)); });
  });

  // forgot password
  $('#f-forgot').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, btn = $('button[type=submit]', f); msg('forgot', '');
    busy(btn, true, 'Sending…');
    var email = f.email.value.trim().toLowerCase();
    api('forgot', { email: email }).then(function () {
      busy(btn, false);
      $('#sent-to').textContent = email;
      $('#sent-what').textContent = 'set a new password (if this email has a members account).';
      show('sent');
    }).catch(function (err) { busy(btn, false); msg('forgot', friendlyError(err)); });
  });

  // set a new password after opening the reset link
  $('#f-newpass').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, btn = $('button[type=submit]', f); msg('newpass', '');
    if (f.password.value.length < 8) return msg('newpass', 'Please choose a password with at least 8 characters.');
    if (f.password.value !== f.password2.value) return msg('newpass', 'The two passwords don’t match.');
    busy(btn, true, 'Saving…');
    api('reset', { token: state.resetToken, password: f.password.value }).then(function () {
      busy(btn, false); f.reset(); state.resetToken = null;
      toast('Your new password is saved.'); loadApp();
    }).catch(function (err) { busy(btn, false); msg('newpass', friendlyError(err)); });
  });

  root.addEventListener('click', function (e) {
    var go = e.target.closest('[data-go]');
    if (go) { e.preventDefault(); ['signin', 'signup', 'forgot'].forEach(function (v) { msg(v, ''); }); show(go.getAttribute('data-go')); }
    if (e.target.closest('[data-signout]')) {
      e.preventDefault();
      api('logout').finally(function () { state = { role: null, staff: false, me: null, all: [], resetToken: null }; $('#me-panel').innerHTML = ''; show('signin'); });
    }
  });

  // password show/hide
  root.addEventListener('click', function (e) {
    var b = e.target.closest('.pw-toggle'); if (!b) return;
    var i = b.parentNode.querySelector('input'); var on = i.type === 'password';
    i.type = on ? 'text' : 'password'; b.textContent = on ? 'Hide' : 'Show'; b.setAttribute('aria-pressed', on);
  });

  // ---------- session ----------
  // Links from emails arrive as login.html#verify=TOKEN or #reset=TOKEN.
  function start() {
    var h = location.hash, m;
    if ((m = h.match(/^#verify=([a-f0-9]{64})$/))) {
      history.replaceState(null, '', here);
      api('verify', { token: m[1] }).then(function () { toast('Your email is confirmed. Welcome!'); loadApp(); })
        .catch(function (err) { loadApp(function () { msg('signin', friendlyError(err)); toast(friendlyError(err), 'err'); }); });
    } else if ((m = h.match(/^#reset=([a-f0-9]{64})$/))) {
      history.replaceState(null, '', here);
      state.resetToken = m[1]; show('newpass');
    } else return false;
    return true;
  }
  if (!start()) loadApp();
  // the email link can also open while this page is already showing: react to the new #verify / #reset
  window.addEventListener('hashchange', start);

  function loadApp(after) {
    show('loading');
    api('me').then(function (d) {
      if (!d.user) { show('signin'); if (after) after(); return; }
      state.role = d.user.role; state.staff = d.staff; state.me = d.member; state.all = [];
      $('#who-name').textContent = state.me ? state.me.full_name : d.user.email;
      $('#who-role').textContent = state.staff ? roleLabel(state.role) : 'Member';
      $('#tab-staff').hidden = !state.staff;
      show('app');
      if (state.me) { renderMe(); } else { $('#me-panel').innerHTML = noRecordHtml(); }
      openTab(state.staff && !state.me ? 'staff' : 'me');
      if (after) after();
    }).catch(function (err) { show('signin'); msg('signin', friendlyError(err)); });
  }
  function roleLabel(r) { return { super_admin: 'Super admin', admin: 'Admin', senior_pastor: 'Senior pastor', pastor: 'Pastor' }[r] || r; }
  function noRecordHtml() {
    return '<div class="p-card"><h3>We couldn’t find your member record</h3><p>Your login works, but it isn’t linked to a member record yet. Please <a href="' + OFFICE_WA + '" target="_blank" rel="noopener">message the church office on WhatsApp</a> and we’ll sort it out.</p></div>';
  }

  // tabs
  function openTab(t) {
    $$('.p-tab').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.tab === t ? 'true' : 'false'); });
    $('#me-panel').hidden = t !== 'me'; $('#staff-panel').hidden = t !== 'staff';
    if (t === 'staff' && !state.all.length) loadAll();
  }
  $$('.p-tab').forEach(function (b) { b.addEventListener('click', function () { openTab(b.dataset.tab); }); });

  // ---------- files ----------
  function uploadFile(memberId, kind, file) {
    if (!file) return Promise.reject(new Error('No file chosen'));
    if (file.size > MAX_MB * 1024 * 1024) return Promise.reject(new Error('Payload too large'));
    var fd = new FormData(); fd.append('member_id', memberId); fd.append('kind', kind); fd.append('file', file);
    return api('upload', fd, true).then(function (d) { return d.member; });
  }

  // ---------- my profile ----------
  var LOCS = ['Bethel', 'Fahaheel', 'NECK, Kuwait City'];
  function opt(list, cur, blank) {
    return (blank ? '<option value="">' + blank + '</option>' : '') + list.map(function (o) { return '<option' + (o === cur ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('');
  }
  function profileForm(m, staffMode) {
    var id = staffMode ? 'st' : 'me';
    return '' +
      '<form class="p-card p-form" data-form="details" data-id="' + esc(m.id) + '">' +
        '<h3>Personal details</h3>' +
        (staffMode ? '<label class="wide">Email (used to sign in)<input name="email" type="email" required value="' + esc(m.email) + '"></label>' : '') +
        '<label class="wide">Full name<input name="full_name" required autocomplete="name" value="' + esc(m.full_name) + '"></label>' +
        '<label>Date of birth<input name="date_of_birth" type="date" value="' + esc(m.date_of_birth || '') + '"></label>' +
        '<label>Gender<select name="gender">' + opt(['Male', 'Female'], m.gender, 'Choose') + '</select></label>' +
        '<label>Marital status<select name="marital_status">' + opt(['Single', 'Married', 'Widowed', 'Other'], m.marital_status, 'Choose') + '</select></label>' +
        '<label>Where I usually worship<select name="home_location">' + opt(LOCS, m.home_location, 'Choose') + '</select></label>' +
        '<label class="wide">Address in Kuwait<textarea name="address" rows="2" autocomplete="street-address">' + esc(m.address || '') + '</textarea></label>' +
        '<div class="p-save"><button class="btn btn-sand" type="submit">Save details</button></div>' +
      '</form>' +
      '<form class="p-card p-form" data-form="contact" data-id="' + esc(m.id) + '">' +
        '<h3>Contact numbers</h3><p class="p-hint">So the church can call you back or reach you on WhatsApp.</p>' +
        '<label>Call-back number<input name="phone_callback" type="tel" inputmode="tel" autocomplete="tel" placeholder="+965 …" value="' + esc(m.phone_callback || '') + '"></label>' +
        '<label>WhatsApp number<input name="whatsapp" type="tel" inputmode="tel" placeholder="+965 …" value="' + esc(m.whatsapp || '') + '"></label>' +
        '<label class="check wide"><input type="checkbox" name="same"' + (m.whatsapp && m.whatsapp === m.phone_callback ? ' checked' : '') + '> My WhatsApp number is the same as my call-back number</label>' +
        '<div class="p-save"><button class="btn btn-sand" type="submit">Save numbers</button></div>' +
      '</form>' +
      '<form class="p-card p-form" data-form="baptism" data-id="' + esc(m.id) + '">' +
        '<h3>Baptism</h3><p class="p-hint">Leave this empty if you haven’t been baptised yet.</p>' +
        '<label>Date of baptism<input name="baptism_date" type="date" value="' + esc(m.baptism_date || '') + '"></label>' +
        '<label>Country<input name="baptism_country" autocomplete="country-name" value="' + esc(m.baptism_country || '') + '"></label>' +
        '<label class="wide">Church<input name="baptism_church" placeholder="Name of the church" value="' + esc(m.baptism_church || '') + '"></label>' +
        '<label class="wide">Pastor who baptised you<input name="baptism_pastor" value="' + esc(m.baptism_pastor || '') + '"></label>' +
        '<div class="wide p-file" data-file="cert">' +
          '<span class="p-file-label">Baptism certificate <em>(optional)</em></span>' +
          '<div class="p-file-row"><span class="p-file-name" data-cert-name>' + (m.baptism_cert_path ? 'Certificate uploaded' : 'No certificate uploaded') + '</span>' +
          (m.baptism_cert_path ? '<button type="button" class="p-link" data-cert-view>View</button><button type="button" class="p-link danger" data-cert-remove>Remove</button>' : '') +
          '<label class="btn btn-line-dark p-upload">' + (m.baptism_cert_path ? 'Replace' : 'Upload') + ' certificate<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" data-cert-input hidden></label></div>' +
          '<small class="p-hint">PDF, JPG or PNG, up to ' + MAX_MB + ' MB.</small>' +
        '</div>' +
        '<div class="p-save"><button class="btn btn-sand" type="submit">Save baptism details</button></div>' +
      '</form>' +
      '<section class="p-card" data-family data-id="' + esc(m.id) + '">' +
        '<h3>My family</h3><p class="p-hint">Add the people in your household, including children.</p>' +
        '<ul class="p-family" data-family-list><li class="p-empty">Loading…</li></ul>' +
        '<details class="p-add"><summary class="btn btn-line-dark">Add a family member</summary>' + familyForm({}, id) + '</details>' +
      '</section>';
  }
  function familyForm(f, idp) {
    var REL = ['Spouse', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister', 'Other'];
    return '<form class="p-form p-fam-form" data-form="family"' + (f.id ? ' data-fid="' + esc(f.id) + '"' : '') + '>' +
      '<label class="wide">Full name<input name="full_name" required value="' + esc(f.full_name || '') + '"></label>' +
      '<label>Relationship<select name="relationship" required>' + opt(REL, f.relationship, 'Choose') + '</select></label>' +
      '<label>Date of birth<input name="date_of_birth" type="date" value="' + esc(f.date_of_birth || '') + '"></label>' +
      '<label>Phone (optional)<input name="phone" type="tel" inputmode="tel" value="' + esc(f.phone || '') + '"></label>' +
      '<label>Baptised?<select name="is_baptized">' + opt(['Yes', 'No'], f.is_baptized === true ? 'Yes' : f.is_baptized === false ? 'No' : '', 'Not sure') + '</select></label>' +
      '<div class="p-save">' + (f.id ? '<button type="button" class="p-link" data-fam-cancel>Cancel</button>' : '') + '<button class="btn btn-sand" type="submit">' + (f.id ? 'Save' : 'Add to my family') + '</button></div>' +
    '</form>';
  }

  function renderMe() {
    var m = state.me;
    $('#me-panel').innerHTML =
      '<div class="p-card p-head">' +
        '<div class="p-photo" data-photo>' + '<span>' + esc(initials(m.full_name)) + '</span></div>' +
        '<div class="p-head-txt"><h2>' + esc(m.full_name) + '</h2><p>' + esc(m.email) + '</p>' +
          '<div class="p-head-actions"><label class="btn btn-line-dark p-upload">' + (m.photo_path ? 'Change photo' : 'Add my photo') + '<input type="file" accept="image/jpeg,image/png,image/webp" data-photo-input hidden></label>' +
          (m.photo_path ? '<button type="button" class="p-link danger" data-photo-remove>Remove photo</button>' : '') + '</div></div>' +
      '</div>' + profileForm(m, false);
    var old = $('#me-panel'), panel = old.cloneNode(true); old.parentNode.replaceChild(panel, old); // fresh element: no duplicate handlers
    paintPhoto($('[data-photo]', panel), m);
    loadFamily(panel, m.id);
    wireProfile(panel, m, function (updated) { state.me = updated; $('#who-name').textContent = updated.full_name; });
  }
  function paintPhoto(el, m) {
    if (!el || !m.photo_path) return;
    el.innerHTML = '<img src="' + esc(fileUrl(m, 'photo')) + '" alt="Photo of ' + esc(m.full_name) + '">';
  }

  // one wiring for both "my profile" and the staff edit view
  function wireProfile(panel, m, onSaved) {
    function patch(fields, btn) {
      busy(btn, true, 'Saving…');
      return api('member_update', { id: m.id, fields: fields }).then(function (d) {
        busy(btn, false);
        Object.assign(m, d.member); onSaved && onSaved(m); toast('Saved.');
        return m;
      }, function (err) { busy(btn, false); toast(friendlyError(err), 'err'); throw err; });
    }
    var same = $('[data-form=contact] [name=same]', panel);
    function syncSame() { var f = $('[data-form=contact]', panel); if (same.checked) { f.whatsapp.value = f.phone_callback.value; } f.whatsapp.readOnly = same.checked; }
    same.addEventListener('change', syncSame);
    $('[data-form=contact] [name=phone_callback]', panel).addEventListener('input', function () { if (same.checked) syncSame(); });
    if (same.checked) syncSame();

    panel.addEventListener('submit', function (e) {
      var f = e.target, kind = f.getAttribute('data-form'); if (!kind) return;
      e.preventDefault();
      var btn = $('button[type=submit]', f);
      if (kind === 'details') {
        var d = { full_name: val(f.full_name.value), date_of_birth: val(f.date_of_birth.value), gender: val(f.gender.value), marital_status: val(f.marital_status.value), home_location: val(f.home_location.value), address: val(f.address.value) };
        if (f.email) d.email = val(f.email.value) && f.email.value.trim().toLowerCase();
        if (!d.full_name) return toast('Please enter a name.', 'err');
        patch(d, btn);
      } else if (kind === 'contact') {
        patch({ phone_callback: val(f.phone_callback.value), whatsapp: val(f.whatsapp.value) }, btn);
      } else if (kind === 'baptism') {
        patch({ baptism_date: val(f.baptism_date.value), baptism_country: val(f.baptism_country.value), baptism_church: val(f.baptism_church.value), baptism_pastor: val(f.baptism_pastor.value) }, btn);
      } else if (kind === 'family') {
        var row = { full_name: val(f.full_name.value), relationship: val(f.relationship.value), date_of_birth: val(f.date_of_birth.value), phone: val(f.phone.value), is_baptized: f.is_baptized.value === 'Yes' ? true : f.is_baptized.value === 'No' ? false : null };
        if (!row.full_name || !row.relationship) return toast('Please add a name and relationship.', 'err');
        busy(btn, true, 'Saving…');
        var fid = f.getAttribute('data-fid');
        api('family_save', Object.assign({ member_id: m.id, id: fid || null }, row)).then(function () {
          busy(btn, false);
          toast(fid ? 'Saved.' : 'Family member added.');
          if (!fid) { f.reset(); var det = f.closest('details'); if (det) det.open = false; }
          loadFamily(panel, m.id);
        }, function (err) { busy(btn, false); toast(friendlyError(err), 'err'); });
      }
    });

    panel.addEventListener('change', function (e) {
      var t = e.target;
      var kind = t.matches('[data-photo-input]') ? 'photo' : t.matches('[data-cert-input]') ? 'cert' : '';
      if (kind && t.files[0]) {
        toast(kind === 'photo' ? 'Uploading the photo…' : 'Uploading the certificate…', 'info');
        uploadFile(m.id, kind, t.files[0]).then(function (updated) { Object.assign(m, updated); onSaved && onSaved(m); toast('Saved.'); refresh(); })
          .catch(function (err) { toast(friendlyError(err), 'err'); });
      }
    });

    panel.addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest('[data-cert-view]')) window.open(fileUrl(m, 'cert'), '_blank', 'noopener');
      var rm = t.closest('[data-cert-remove]') ? 'cert' : t.closest('[data-photo-remove]') ? 'photo' : '';
      if (rm && confirmDel(rm === 'cert' ? 'Remove the baptism certificate?' : 'Remove the photo?')) {
        api('file_remove', { member_id: m.id, kind: rm }).then(function (d) { Object.assign(m, d.member); onSaved && onSaved(m); toast('Removed.'); refresh(); })
          .catch(function (err) { toast(friendlyError(err), 'err'); });
      }
      var ed = t.closest('[data-fam-edit]');
      if (ed) { var li = ed.closest('li'); var f = (panel._family || []).filter(function (x) { return String(x.id) === li.dataset.fid; })[0]; if (f) li.innerHTML = familyForm(f); }
      if (t.closest('[data-fam-cancel]')) loadFamily(panel, m.id);
      var del = t.closest('[data-fam-del]');
      if (del && confirmDel('Remove this person from your family list?')) {
        api('family_delete', { id: +del.closest('li').dataset.fid }).then(function () { toast('Removed.'); loadFamily(panel, m.id); })
          .catch(function (err) { toast(friendlyError(err), 'err'); });
      }
    });
    function refresh() { if (panel.id === 'me-panel') renderMe(); else openMember(m.id); }
  }
  function confirmDel(q) { return window.confirm(q); }

  function loadFamily(panel, memberId) {
    panel = panel || $('#me-panel'); memberId = memberId || (state.me && state.me.id);
    var list = $('[data-family-list]', panel); if (!list || !memberId) return;
    api('family_list', { member_id: memberId }).then(function (r) {
      var fam = r.family.map(function (f) { f.is_baptized = f.is_baptized == null ? null : !!+f.is_baptized; return f; });
      panel._family = fam;
      list.innerHTML = fam.length ? fam.map(function (f) {
        var bits = [f.relationship, f.date_of_birth ? 'Born ' + fmtDate(f.date_of_birth) : '', f.is_baptized === true ? 'Baptised' : '', f.phone || ''].filter(Boolean);
        return '<li data-fid="' + esc(f.id) + '"><span class="p-av sm">' + esc(initials(f.full_name)) + '</span><div><b>' + esc(f.full_name) + '</b><small>' + esc(bits.join(' · ')) + '</small></div>' +
          '<span class="p-row-actions"><button type="button" class="p-link" data-fam-edit>Edit</button><button type="button" class="p-link danger" data-fam-del>Remove</button></span></li>';
      }).join('') : '<li class="p-empty">No family members added yet.</li>';
    }).catch(function (err) { list.innerHTML = '<li class="p-empty">' + esc(friendlyError(err)) + '</li>'; });
  }

  // ---------- staff dashboard ----------
  function loadAll() {
    var box = $('#staff-list'); box.innerHTML = '<p class="p-empty">Loading members…</p>';
    api('members_list').then(function (d) {
      var a = state.all = d.members;
      $('#st-total').textContent = a.length;
      $('#st-active').textContent = a.filter(function (m) { return m.signed_up; }).length;
      $('#st-baptised').textContent = a.filter(function (m) { return m.baptism_date || m.baptism_church; }).length;
      $('#st-family').textContent = a.reduce(function (n, m) { return n + m.family_count; }, 0);
      renderList();
    }).catch(function (err) { box.innerHTML = '<p class="p-empty">' + esc(friendlyError(err)) + '</p>'; });
  }
  function renderList() {
    var q = ($('#st-search').value || '').trim().toLowerCase(), loc = $('#st-loc').value, box = $('#staff-list');
    var rows = state.all.filter(function (m) {
      if (loc && m.home_location !== loc) return false;
      if (!q) return true;
      return [m.full_name, m.email, m.phone_callback, m.whatsapp, m.baptism_church].join(' ').toLowerCase().indexOf(q) > -1;
    });
    $('#st-count').textContent = rows.length === state.all.length ? rows.length + ' members' : rows.length + ' of ' + state.all.length + ' members';
    box.innerHTML = rows.length ? '<ul class="p-mlist">' + rows.map(function (m) {
      var th = fileUrl(m, 'photo');
      return '<li><button type="button" data-open="' + esc(m.id) + '">' +
        (th ? '<img class="p-av" src="' + esc(th) + '" alt="">' : '<span class="p-av">' + esc(initials(m.full_name)) + '</span>') +
        '<span class="p-m-main"><b>' + esc(m.full_name) + '</b><small>' + esc(m.email) + '</small></span>' +
        '<span class="p-m-col">' + esc(m.home_location || '—') + '</span>' +
        '<span class="p-m-col">' + esc(m.whatsapp || m.phone_callback || '—') + '</span>' +
        '<span class="p-m-col">' + (m.baptism_date ? 'Baptised ' + esc(fmtDate(m.baptism_date)) : m.baptism_church ? 'Baptised' : '—') + '</span>' +
        '<span class="p-pill ' + (m.signed_up ? 'on' : '') + '">' + (m.signed_up ? (m.role && m.role !== 'member' ? roleLabel(m.role) : 'Signed up') : 'Not signed up') + '</span>' +
      '</button></li>';
    }).join('') + '</ul>' : '<p class="p-empty">' + (state.all.length ? 'No members match your search.' : 'No members yet. Add the first one with “Add a member”.') + '</p>';
  }
  $('#st-search').addEventListener('input', function () { if (state.all) renderList(); });
  $('#st-loc').addEventListener('change', function () { if (state.all) renderList(); });
  $('#staff-list').addEventListener('click', function (e) { var b = e.target.closest('[data-open]'); if (b) openMember(b.getAttribute('data-open')); });

  function openMember(id) {
    var m = state.all.filter(function (x) { return String(x.id) === String(id); })[0]; if (!m) return;
    var d = $('#st-detail');
    var wa = waLink(m.whatsapp);
    d.innerHTML =
      '<div class="p-card p-head">' +
        '<div class="p-photo" data-photo><span>' + esc(initials(m.full_name)) + '</span></div>' +
        '<div class="p-head-txt"><h2>' + esc(m.full_name) + '</h2><p>' + esc(m.email) + ' · ' + (m.signed_up ? 'signed up' : 'not signed up yet') + '</p>' +
          '<div class="p-head-actions">' + (wa ? '<a class="btn btn-sand" href="' + esc(wa) + '" target="_blank" rel="noopener">WhatsApp</a>' : '') +
          (m.phone_callback ? '<a class="btn btn-line-dark" href="tel:' + esc(m.phone_callback.replace(/[^\d+]/g, '')) + '">Call ' + esc(m.phone_callback) + '</a>' : '') +
          '<label class="btn btn-line-dark p-upload">' + (m.photo_path ? 'Change photo' : 'Add photo') + '<input type="file" accept="image/jpeg,image/png,image/webp" data-photo-input hidden></label></div></div>' +
        '<button type="button" class="p-close" data-close aria-label="Back to all members">← All members</button>' +
      '</div>' + profileForm(m, true) +
      (state.role === 'super_admin' && (!state.me || state.me.id !== m.id) ?
        '<form class="p-card p-form" data-role-form><h3>Access</h3><p class="p-hint">Pastors and admins can see and edit every member. ' + (m.signed_up ? '' : 'This member can be given a role once they create a password.') + '</p>' +
        '<label>Role<select name="role"' + (m.signed_up ? '' : ' disabled') + '>' + [['member', 'Member'], ['pastor', 'Pastor'], ['senior_pastor', 'Senior pastor'], ['admin', 'Admin'], ['super_admin', 'Super admin']].map(function (o) { return '<option value="' + o[0] + '"' + ((m.role || 'member') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
        '<div class="p-save"><button class="btn btn-sand" type="submit"' + (m.signed_up ? '' : ' disabled') + '>Save role</button></div></form>' : '') +
      '<div class="p-card p-danger"><h3>Remove member</h3><p class="p-hint">Deletes this member, their family list and their files. This can’t be undone.</p><button type="button" class="btn p-btn-danger" data-delete-member>Remove ' + esc(m.full_name) + '</button></div>';
    var fresh = d.cloneNode(true); d.parentNode.replaceChild(fresh, d); d = fresh; // drop old listeners
    d.hidden = false; $('#st-browse').hidden = true;
    paintPhoto($('[data-photo]', d), m);
    wireProfile(d, m, function (u) { var i = state.all.indexOf(m); if (i > -1) state.all[i] = Object.assign(m, u); });
    loadFamily(d, m.id);
    d.addEventListener('click', function (e) {
      if (e.target.closest('[data-close]')) { d.hidden = true; $('#st-browse').hidden = false; renderList(); }
      if (e.target.closest('[data-delete-member]') && window.confirm('Remove ' + m.full_name + ' from the church records? This can’t be undone.')) {
        api('member_delete', { id: m.id }).then(function () { toast('Member removed.'); d.hidden = true; $('#st-browse').hidden = false; loadAll(); })
          .catch(function (err) { toast(friendlyError(err), 'err'); });
      }
    });
    d.addEventListener('submit', function (e) {
      if (!e.target.matches('[data-role-form]')) return;
      e.preventDefault();
      var role = e.target.role.value;
      api('set_role', { member_id: m.id, role: role }).then(function () { m.role = role; toast('Role saved.'); })
        .catch(function (err) { toast(friendlyError(err), 'err'); });
    });
    d.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // add a member (staff)
  $('#f-add').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, btn = $('button[type=submit]', f);
    var row = { full_name: val(f.full_name.value), email: (f.email.value || '').trim().toLowerCase(), home_location: val(f.home_location.value), whatsapp: val(f.whatsapp.value) };
    if (!row.full_name || !row.email) return toast('Please enter a name and email.', 'err');
    busy(btn, true, 'Adding…');
    api('member_add', row).then(function () {
      busy(btn, false);
      f.reset(); f.closest('details').open = false;
      toast(row.full_name + ' added. They can now create a password on this page with ' + row.email + '.');
      loadAll();
    }).catch(function (err) { busy(btn, false); toast(friendlyError(err), 'err'); });
  });

  // CSV export for staff
  $('#st-export').addEventListener('click', function () {
    var cols = ['full_name', 'email', 'home_location', 'phone_callback', 'whatsapp', 'date_of_birth', 'gender', 'marital_status', 'address', 'baptism_date', 'baptism_church', 'baptism_pastor', 'baptism_country'];
    var csv = [cols.join(',')].concat(state.all.map(function (m) { return cols.map(function (c) { var v = m[c] == null ? '' : String(m[c]); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','); })).join('\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = 'gmi-members.csv'; a.click();
  });
})();
