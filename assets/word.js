/* Word posts: posters (Tamil / Sinhala / English) with short audio, for a day, a week or a month.
   Used by the home page ("Hear the Word") and word.html (all posts).
   To add a post: put the files in assets/word/ and add an entry at the TOP of the list.
   from/to are dates (YYYY-MM-DD, Kuwait time). For a daily post use the same date for both. */
window.GMI_WORD = [
  {
    from: '2026-12-01', to: '2026-12-31',
    title: 'The Word became flesh',
    posters: [
      { lang: 'Tamil', src: 'assets/word/2026-12-christmas-tamil.jpg' },
      { lang: 'Sinhala', src: 'assets/word/2026-12-christmas-sinhala.jpg' },
      { lang: 'English', src: 'assets/word/2026-12-christmas-english.jpg' }
    ],
    audio: [
      { label: 'Tamil & Sinhala', src: 'assets/word/2026-12-christmas-tamil-sinhala.m4a', length: '13 min' },
      { label: 'English', src: 'assets/word/2026-12-christmas-english.m4a', length: '15 min' }
    ]
  }
];

window.GMI_renderWord = function (box, posts) {
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function d(s) { var p = s.split('-'); return { y: +p[0], m: +p[1] - 1, d: +p[2] }; }
  function when(w) {
    var a = d(w.from), b = d(w.to);
    if (w.from === w.to) return a.d + ' ' + MON[a.m] + ' ' + a.y;
    return a.d + (a.m !== b.m ? ' ' + MON[a.m] : '') + '–' + b.d + ' ' + MON[b.m] + ' ' + b.y;
  }
  function kind(w) {
    var days = Math.round((Date.UTC(d(w.to).y, d(w.to).m, d(w.to).d) - Date.UTC(d(w.from).y, d(w.from).m, d(w.from).d)) / 864e5) + 1;
    return days === 1 ? 'Word for the day' : days <= 7 ? 'Word for the week' : 'Word for the month';
  }
  box.innerHTML = posts.map(function (w, n) {
    var tabs = w.posters.map(function (p, i) {
      return '<button type="button" role="tab" aria-selected="' + (i === 0) + '" data-i="' + i + '">' + esc(p.lang) + '</button>';
    }).join('');
    var first = w.posters[0];
    return '<article class="word-card" data-n="' + n + '">' +
      '<a class="word-poster" href="' + esc(first.src) + '" target="_blank" rel="noopener" aria-label="Open the poster full size">' +
        '<img src="' + esc(first.src) + '" alt="' + esc(w.title + ' poster in ' + first.lang) + '" loading="lazy"></a>' +
      '<div class="word-info">' +
        '<span class="word-kind">' + esc(kind(w)) + ' · ' + esc(when(w)) + '</span>' +
        '<h3>' + esc(w.title) + '</h3>' +
        (w.posters.length > 1 ? '<div class="word-tabs" role="tablist" aria-label="Poster language">' + tabs + '</div>' : '') +
        (w.audio || []).map(function (a) {
          return '<div class="word-audio"><p><b>Listen in ' + esc(a.label) + '</b>' + (a.length ? ' · ' + esc(a.length) : '') + '</p>' +
            '<audio controls preload="none" src="' + esc(a.src) + '"></audio></div>';
        }).join('') +
      '</div></article>';
  }).join('');
  box.onclick = function (e) {
    var b = e.target.closest('.word-tabs button'); if (!b) return;
    var card = b.closest('.word-card'), w = posts[+card.dataset.n], p = w.posters[+b.dataset.i];
    card.querySelectorAll('.word-tabs button').forEach(function (x) { x.setAttribute('aria-selected', x === b); });
    var img = card.querySelector('.word-poster img');
    img.src = p.src; img.alt = w.title + ' poster in ' + p.lang;
    card.querySelector('.word-poster').href = p.src;
  };
  // only one recording plays at a time
  box.addEventListener('play', function (e) {
    box.querySelectorAll('audio').forEach(function (a) { if (a !== e.target) a.pause(); });
  }, true);
};
