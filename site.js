// URLから「.html」「index.html」を見えなくする（GitHub Pages は /terms で terms.html を表示する）
(() => {
  if (location.protocol === 'file:') {
    // パソコンで直接開いたときは、.html なしのリンクでは開けないので元に戻す
    document.querySelectorAll('a[href]').forEach(a => {
      const h = a.getAttribute('href');
      let m;
      if ((m = h.match(/^\.\/(#.*)?$/))) a.setAttribute('href', 'index.html' + (m[1] || ''));
      else if ((m = h.match(/^(terms|feedback)(#.*)?$/))) a.setAttribute('href', m[1] + '.html' + (m[2] || ''));
    });
    return;
  }
  // terms.html / index.html で開かれたときも、アドレス欄を /terms・/ に書き換える（ページは読み込み直さない）
  const p = location.pathname;
  const clean = p.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
  if (clean !== p) history.replaceState(history.state, '', clean + location.search + location.hash);
})();
