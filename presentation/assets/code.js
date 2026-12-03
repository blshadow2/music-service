(() => {
  const keywords = new Set([
    'abstract accessor any as asserts async await bigint boolean break case catch class const constructor',
    'continue debugger declare default delete do else enum export extends finally for from function get',
    'global if implements import in infer instanceof interface is keyof let module namespace never new',
    'number object of out override private protected public readonly return satisfies set static string',
    'super switch symbol this throw try type typeof undefined unique unknown using var void while with yield'
  ].join(' ').split(' '));

  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escape = value => String(value).replace(/[&<>"']/g, character => entities[character]);
  const selected = (number, ranges) => ranges.some(([start, end]) => number >= start && number <= end);

  function tokenize(source, lang) {
    const stringsAndComments = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`/;
    const numbers = /0[xX][\da-fA-F_]+n?|0[bB][01_]+n?|0[oO][0-7_]+n?|\d[\d_]*n|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?/;
    const identifiers = /[$_\p{ID_Start}][$\u200C\u200D\p{ID_Continue}]*/u;
    const tokens = new RegExp([stringsAndComments, numbers, identifiers].map(pattern => pattern.source).join('|'), 'gu');
    let result = '';
    let offset = 0;
    for (const match of source.matchAll(tokens)) {
      const [value] = match;
      let style;
      if (value.startsWith('/')) style = 'comment';
      else if (value.startsWith('"') || value.startsWith("'") || value.startsWith('`')) style = 'string';
      else if (/^(?:\.?\d|(?:true|false|null)$)/.test(value)) style = 'literal';
      else if (lang === 'ts' && keywords.has(value)) style = 'keyword';
      result += escape(source.slice(offset, match.index));
      result += value.split('\n').map(line => style
        ? `<span class="code-${style}">${escape(line)}</span>`
        : escape(line)).join('\n');
      offset = match.index + value.length;
    }
    return result + escape(source.slice(offset));
  }

  function block(source, { lang = 'ts', highlight = [], file } = {}) {
    const lines = tokenize(source.replace(/\r\n?/g, '\n'), lang).split('\n')
      .map((line, index) => {
        const number = index + 1;
        return `<span class="code-line${selected(number, highlight) ? ' code-focus' : ''}" data-line="${number}">${line}</span>`;
      }).join('\n');
    const caption = file ? `<figcaption class="code-file"><code>${escape(file)}</code></figcaption>` : '';
    return `<figure class="code-block">${caption}<pre><code>${lines}</code></pre></figure>`;
  }

  function focus(el, ranges = []) {
    for (const line of el.querySelectorAll('.code-line')) {
      line.classList.toggle('code-focus', selected(Number(line.dataset.line), ranges));
    }
  }

  window.Code = { block, focus };
})();
