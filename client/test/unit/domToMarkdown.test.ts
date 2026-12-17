import { describe, it, expect, beforeEach } from 'vitest';
// @ts-expect-error plain JS module shared with the prerender script
import { domToMarkdown } from '../../../scripts/lib/dom-to-markdown.mjs';

describe('domToMarkdown', () => {
  beforeEach(() => {
    document.title = 'Page title';
  });

  it('converts headings, paragraphs, links, emphasis and lists', () => {
    document.body.innerHTML = `
      <nav><a href="/grids">Grids</a></nav>
      <main>
        <h1>FAQ <span>MotsFlex</span></h1>
        <section><h2>Is it free?</h2><p>Yes, <strong>entirely</strong>. See the <a href="/en/manual">manual</a>.</p></section>
        <ul><li>One</li><li>Two<ul><li>Nested</li></ul></li></ul>
        <ol><li>First</li><li>Second</li></ol>
        <blockquote><p>Quoted</p></blockquote>
      </main>`;
    expect(domToMarkdown('main', 'https://motsflex.com')).toBe(
      [
        '# FAQ MotsFlex',
        '## Is it free?',
        'Yes, **entirely**. See the [manual](https://motsflex.com/en/manual).',
        '- One\n- Two\n  - Nested',
        '1. First\n2. Second',
        '> Quoted',
      ].join('\n\n') + '\n'
    );
  });

  it('drops decorative, hidden and interactive content', () => {
    document.body.innerHTML = `
      <main>
        <h1>Title</h1>
        <div aria-hidden="true">O I U N L</div>
        <div role="img" aria-label="grid"><span>F</span><span>I</span></div>
        <div data-md="skip">Colonne 7</div>
        <button>Click</button>
        <p hidden>secret</p>
        <p>Kept</p>
      </main>`;
    expect(domToMarkdown('main', 'https://motsflex.com')).toBe('# Title\n\nKept\n');
  });

  it('falls back to the document title when there is no h1', () => {
    document.body.innerHTML = '<main><p>Body</p></main>';
    expect(domToMarkdown('main', 'https://motsflex.com')).toBe('# Page title\n\nBody\n');
  });
});
