/** HMWEB: facts about the files, worked out by the office. */
import { describe, expect, it } from 'vitest';
import type { WorkFile } from '../server/work/files.ts';
import { inspect } from '../server/work/inspect.ts';

const f = (text: string, name = 'index.html'): WorkFile => ({ name, size: text.length, text });
const page = (body: string) => `<!doctype html><html lang="pt"><head><meta name="viewport" content="x"><title>T</title></head><body>${body}</body></html>`;
const codes = (body: string, others: WorkFile[] = []) => inspect([...others], [f(page(body))]).checks.map((c) => [c.code, c.detail]);

describe('changes', () => {
  it('finds separate changes, additions and removals', () => {
    const { changes } = inspect([f('a\nb\nc\nd\ne\nf')], [f('a\nB\nc\nd\nnova\ne')]);
    expect(changes).toEqual([{ name: 'index.html', kind: 'changed', added: 2, removed: 2, diff: '@ 2\n- b\n+ B\n@ 5\n+ nova\n@ 7\n- f' }]);
  });
  it('ignores line endings, and knows a new file and one written again', () => {
    expect(inspect([f('a\r\nb')], [f('a\nb'), f('x\ny', 'novo.css')]).changes).toEqual([
      { name: 'index.html', kind: 'same', added: 0, removed: 0 },
      { name: 'novo.css', kind: 'new', added: 2, removed: 0 },
    ]);
  });
  it('claims nothing without a copy, or about what it could not read', () => {
    expect(inspect(null, [f('a')])).toMatchObject({ compared: false, changes: [] });
    expect(inspect([{ name: 'a.png', size: 1 }], [{ name: 'a.png', size: 2 }]).changes[0].kind).toBe('unknown');
  });
  it('shows the point of the change in a very long line, and survives big files', () => {
    const long = 'x'.repeat(5000);
    const [c] = inspect([f(`${long}velho`)], [f(`${long}novo`)]).changes;
    expect(c.diff).toContain('xvelho');
    expect(c.diff).toContain('xnovo');
    const many = (s: string) => Array.from({ length: 5000 }, (_, i) => `${s}${i}`).join('\n');
    expect(inspect([f(many('a'))], [f(many('b'))]).changes[0]).toMatchObject({ added: 5000, removed: 5000, cut: true });
  });
});

describe('checks', () => {
  it('says nothing about a sound page', () => {
    const body = '<main><p>um<p>dois<br><img src="f.png" alt=""><a href="#fim">x</a><a href="https://a.b/c">y</a><a href="sobre/">s</a><a href="tel:1">t</a><div id="fim"></div></main><script>if (a<b) "<div>"</script><!-- <div> -->';
    expect(codes(body, [{ name: 'f.png', size: 1 }, f('x', 'sobre/index.html')])).toEqual([]);
  });
  it('finds what is wrong, with the line', () => {
    expect(codes('<div><img src="n.png"><i id="a"></i><i id="a"></i><a href="#nada">x</a>')).toEqual([
      ['unclosed', '<div>'],
      ['dup_id', 'a'],
      ['img_alt', 'n.png'],
      ['broken_link', 'n.png'],
      ['broken_anchor', '#nada'],
    ]);
    expect(inspect([], [f('<html>\n<body>\n<img src="data:x">\n</body></html>')]).checks).toEqual([
      { file: 'index.html', code: 'title' },
      { file: 'index.html', code: 'lang' },
      { file: 'index.html', code: 'viewport' },
      { file: 'index.html', code: 'img_alt', detail: 'data:x', line: 3 },
    ]);
  });
});
