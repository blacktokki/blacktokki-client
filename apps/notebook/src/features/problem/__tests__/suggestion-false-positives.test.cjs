/* eslint-env node */
const domino = require('@mixmark-io/domino');
const assert = require('node:assert/strict');
const { after, test } = require('node:test');

const loadTs = require('../../inductiveTemplate/__tests__/loadTs.cjs');
const prepared = new WeakSet();
// Domino's tag-only selectors return collections without the browser NodeList API.
const prepare = (node) => {
  if (prepared.has(node)) return node;
  prepared.add(node);
  if (node.querySelectorAll) {
    const query = node.querySelectorAll.bind(node);
    Object.defineProperty(node, 'querySelectorAll', {
      value: (selector) => Array.from(query(selector), prepare),
    });
  }
  if (node.cloneNode) {
    const clone = node.cloneNode.bind(node);
    Object.defineProperty(node, 'cloneNode', { value: (deep) => prepare(clone(deep)) });
  }
  return node;
};
const previous = {
  DOMParser: global.DOMParser,
  Node: global.Node,
  location: global.location,
  document: global.document,
};
global.location = { origin: 'https://notebook.test', href: 'https://notebook.test/Home' };
global.Node = domino.createWindow('').Node;
global.DOMParser = class {
  parseFromString(html) {
    return prepare(domino.createWindow(html, global.location.href).document);
  }
};
global.document = new global.DOMParser().parseFromString('');
after(() => Object.assign(global, previous));

const editor = loadTs('../../../../../packages/blacktokki-editor/src/lib/dom.ts');
const { renderer } = loadTs('../../../../../packages/blacktokki-editor/src/lib/markdown.ts');
const { generateVirtualFolderNotes } = loadTs('../../services/storage/fsHelper.ts', {
  '@blacktokki/editor': { ...editor, toHtml: renderer },
});
const search = loadTs('../../components/SearchBar.tsx', {
  '@blacktokki/core': {},
  '@blacktokki/editor': editor,
  '@react-navigation/native': {},
  'react-native': { StyleSheet: { create: (styles) => styles } },
  'react-native-vector-icons/FontAwesome': {},
  '../hooks/useBoardStorage': {},
  '../hooks/useExtension': {},
  '../hooks/useKeywordStorage': {},
  '../hooks/useNoteStorage': {},
  '../hooks/useNotebookTheme': {},
  '../hooks/useUsageMode': {},
});
const { getData, getValidationData, matchUnlinkedKeyword } = loadTs('../problem/useProblem.ts', {
  '@blacktokki/account': {},
  '@blacktokki/editor': editor,
  '../../components/SearchBar': search,
  '../../hooks/useBoardStorage': {},
  '../../hooks/useNoteStorage': {
    getSplitTitle: (title) =>
      title.includes('/')
        ? [title.slice(0, title.lastIndexOf('/')), title.split('/').at(-1)]
        : [title],
  },
  '../../hooks/useUsageMode': {},
});
let notebookId = 8000;
const note = (title, description) => ({ id: title, title, description, updated: '1' });
const suggestions = (pages, title, prefix) =>
  getData(1, notebookId++, pages, []).flatMap((record) =>
    record.title === title ? record.subtitles.filter((subtitle) => subtitle.startsWith(prefix)) : []
  );
const readability = (html) => suggestions([note('Target', html)], 'Target', 'Too high readability');
const { evaluateKnowledgeGraphAxioms } = loadTs('../knowledgeGraph/utils/axioms.ts');

test('synthetic file changes and numbered sublists do not produce duplicate warnings', () => {
  const html = renderer(
    '# Journal: sample/v2.0.0\n\n' +
      '## 2030-04-08 변경 사항\n\n' +
      '- `sample/forms/parser.py`: 같은 예시의 입력·출력 흐름을 수정했다.\n' +
      '- `sample/forms/view.py`: 같은 예시의 입력·출력 흐름을 수정했다.\n\n' +
      '## 2030-04-09 변경 사항\n\n' +
      '- 1. 예시 조회에서 `sampleId`를 우선 사용하도록 수정했다.\n' +
      '- 2. 다음 항목의 `count` 계산을 보완했다.\n'
  );
  const pages = [note('sample__v2.0.0', html)];
  assert.deepEqual(suggestions(pages, pages[0].title, 'Duplicate contents'), []);
});

test('duplicate comparison preserves inline code and link labels', () => {
  for (const html of [
    renderer('- `first.py`: 같은 처리를 수정했다.\n- `second.py`: 같은 처리를 수정했다.'),
    renderer('- [첫 번째](first.md): 확인을 마쳤다.\n- [두 번째](second.md): 확인을 마쳤다.'),
  ]) {
    assert.deepEqual(suggestions([note('Target', html)], 'Target', 'Duplicate contents'), []);
  }
});

test('identical visible contents are detected regardless of HTML source formatting', () => {
  const text = '같은 처리 결과를 기록했다.';
  for (const html of [
    `<p>${text}</p><p>${text}</p>`,
    `<p>${text}</p>\n<p>${text}</p>`,
    `<ul><li>${text}</li><li>${text}</li></ul>`,
    '<ul><li><code>same.py</code>: 수정했다.</li><li><code>same.py</code>: 수정했다.</li></ul>',
  ]) {
    const warnings = suggestions([note('Target', html)], 'Target', 'Duplicate contents');
    assert.equal(warnings.length, 1, html);
  }
});

test('source line wraps do not become separate duplicate sentences', () => {
  const html =
    '<p>같은 시작 문장\n서로 다른 첫째 내용</p>\n<p>같은 시작 문장\n서로 다른 둘째 내용</p>';
  assert.deepEqual(suggestions([note('Target', html)], 'Target', 'Duplicate contents'), []);
});

test('code block lines are excluded while repeated surrounding prose is detected', () => {
  const code = '<pre><code>repeated code line\nrepeated code line</code></pre>';
  assert.deepEqual(suggestions([note('Target', code)], 'Target', 'Duplicate contents'), []);
  assert.deepEqual(
    suggestions(
      [note('Target', '<p>실제 중복된 문장</p>' + code + '<p>실제 중복된 문장</p>')],
      'Target',
      'Duplicate contents'
    ),
    ['Duplicate contents(실제 중복된 문장)']
  );
});

test('list items retain only their own text including empty parents of nested lists', () => {
  assert.deepEqual(editor.findLists('<ul><li>상위 <ol><li>하위</li></ol></li></ul>'), [
    { type: 'ul', items: ['상위', '하위'] },
    { type: 'ol', items: ['하위'] },
  ]);
  assert.deepEqual(editor.findLists('<ul><li><ol><li>하위</li></ol></li><li></li></ul>'), [
    { type: 'ul', items: ['', '하위', ''] },
    { type: 'ol', items: ['하위'] },
  ]);
});

test('empty list suggestions count descendant text but still check each item', () => {
  const cases = [
    [renderer('*   1.  첫 번째 항목\n*   2.  두 번째 항목'), false],
    ['<ul><li><ol><li>중첩된 내용</li></ol></li></ul>', false],
    ['<ol><li><ul><li><ul><li>깊은 내용</li></ul></li></ul></li></ol>', false],
    ['<ul><li><code>identifier</code></li><li><a href="target.md">참조</a></li></ul>', false],
    ['<ul><li></li></ul>', true],
    ['<ul><li><ol></ol></li></ul>', true],
    ['<ul><li><ol><li></li></ol></li></ul>', true],
    ['<ul><li><p>&nbsp;</p><br></li></ul>', true],
    ['<ul><li>상위 내용<ol><li></li><li>다른 내용</li></ol></li></ul>', true],
    ['<ul><li><ol><li>내용</li></ol></li><li></li></ul>', true],
  ];
  for (const [html, empty] of cases) {
    assert.equal(suggestions([note('Target', html)], 'Target', 'Empty list').length, +empty, html);
  }
});

test('keyword matching keeps qualified identifiers intact and returns only the keyword', () => {
  const patterns = new Map();
  for (const text of ['REF-1001', '(REF-1001)', '참조: REF-1001.', 'REF-1001·REF-1002']) {
    assert.equal(matchUnlinkedKeyword(text, 'REF-1001', patterns)?.[0], 'REF-1001', text);
  }
  for (const text of [
    'sample-gamma/REF-1001',
    'sample-beta/REF-1001',
    'docs\\REF-1001',
    'REF-1001-1',
    'REF-1001_extra',
    'REF-1001.md',
    'repo.REF-1001',
    'repo:REF-1001',
    'REF-10010',
    'prefixREF-1001',
    'REF-1001/Decision',
  ]) {
    assert.equal(matchUnlinkedKeyword(text, 'REF-1001', patterns), null, text);
  }
  assert.equal(
    matchUnlinkedKeyword('(sample-gamma/REF-1001)', 'sample-gamma/REF-1001')?.[0],
    'sample-gamma/REF-1001'
  );
  assert.equal(
    matchUnlinkedKeyword('호출 (Sample.display_name).', 'Sample.display_name')?.[0],
    'Sample.display_name'
  );
  assert.equal(matchUnlinkedKeyword('prefixREFx1001', 'REF.1001'), null);
  assert.equal(matchUnlinkedKeyword('본문', ''), null);
});

test('a local REF alias does not suggest linking a different repository identifier', () => {
  const pages = [
    note('catalog/index', renderer('참조: [REF-1001](sample-policy.md)')),
    note('catalog/sample-policy', renderer('# 예시 정책\n\n예시 내용을 정한다.')),
    note('journal/server/ITEM-101', renderer('sample-gamma/REF-1001를 예시 항목으로 기록했다.')),
  ];
  assert.deepEqual(suggestions(pages, pages[2].title, 'Unlinked note keyword'), []);
  pages[2] = { ...pages[2], description: renderer('관련 결정은 REF-1001.') };
  assert.equal(suggestions(pages, pages[2].title, 'Unlinked note keyword').length, 1);
  pages[2] = {
    ...pages[2],
    description: renderer('관련 결정은 [REF-1001](../../catalog/sample-policy.md).'),
  };
  assert.deepEqual(suggestions(pages, pages[2].title, 'Unlinked note keyword'), []);
});

test('an existing alias link suppresses suggestions for other note or paragraph destinations', () => {
  const pages = [
    note('Reference', renderer('참조: [상태 안내](Policy.md#first)')),
    note('Policy', renderer('# First\n\n첫 기준.\n\n# Second\n\n다른 기준.')),
    note('Other', renderer('# First\n\n별도 기준.')),
    note('Reader', renderer('# Local\n\n상태 안내.')),
  ];
  for (const destination of ['#local', 'Policy.md#second', 'Other.md#first']) {
    pages[3] = note('Reader', renderer(`# Local\n\n상태 안내. 참조: [상태 안내](${destination}).`));
    assert.deepEqual(suggestions(pages, 'Reader', 'Unlinked note keyword'), [], destination);
    assert.deepEqual(suggestions(pages, 'Reader', 'Unknown'), [], destination);
  }
  pages[3] = note('Reader', renderer('# Local\n\n상태 안내.'));
  assert.deepEqual(suggestions(pages, 'Reader', 'Unlinked note keyword'), [
    'Unlinked note keyword: 상태 안내 => Policy ▶ first(Reference)',
  ]);
});

test('unlinked keywords produce one item per destination with repeated origins deduplicated', () => {
  const pages = [
    note(
      'ReferenceOne',
      renderer(
        '참조: [상태 안내](Policy.md#first) [상태 안내](Policy.md#first) [상태 안내](Other.md#second)'
      )
    ),
    note('ReferenceTwo', renderer('참조: [상태 안내](Policy.md#First)')),
    note('Policy', renderer('# First\n\n첫 기준.')),
    note('Other', renderer('# Second\n\n다른 기준.')),
    note('Reader', renderer('상태 안내.')),
  ];
  const id = notebookId++;
  const read = (notes) => getData(1, id, notes, []).find((record) => record.title === 'Reader');
  const expected = [
    'Unlinked note keyword: 상태 안내 => Policy ▶ first(ReferenceOne 외 1)',
    'Unlinked note keyword: 상태 안내 => Other ▶ second(ReferenceOne)',
  ];
  assert.deepEqual(
    read(pages).subtitles.filter((s) => s.startsWith('Unlinked')),
    expected
  );
  assert.deepEqual(
    read(pages).subtitles.filter((s) => s.startsWith('Unlinked')),
    expected
  );
  const changed = pages.map((page) =>
    page.title === 'ReferenceOne'
      ? { ...page, description: renderer('참조: [상태 안내](Policy.md#first)') }
      : page
  );
  assert.deepEqual(
    read(changed).subtitles.filter((s) => s.startsWith('Unlinked')),
    ['Unlinked note keyword: 상태 안내 => Policy ▶ first(ReferenceOne 외 1)']
  );
  assert.deepEqual(
    read([pages.at(-1), ...pages.slice(0, -1)]).subtitles.filter((s) => s.startsWith('Unlinked')),
    expected
  );
  assert.deepEqual(
    read(pages.filter((page) => page.title !== 'ReferenceOne')).subtitles.filter((s) =>
      s.startsWith('Unlinked')
    ),
    ['Unlinked note keyword: 상태 안내 => Policy ▶ First(ReferenceTwo)']
  );
  assert.deepEqual(
    read(pages.filter((page) => !page.title.startsWith('Reference'))).subtitles.filter((s) =>
      s.startsWith('Unlinked')
    ),
    []
  );
  assert.deepEqual(
    read(pages).subtitles.filter((s) => s.startsWith('Unlinked')),
    expected
  );
});

test('direct titles and aliases preserve separate destination and keyword items', () => {
  const pages = [
    note('Guide', '<p>첫 기준.</p>'),
    note('Reference', renderer('참조: [gUiDe](Policy.md) [별도 안내](Other.md)')),
    note('Policy', '<p>다른 기준.</p>'),
    note('Other', '<p>별도 기준.</p>'),
    note('Reader', '<p>GUIDE. 별도 안내.</p>'),
  ];
  assert.deepEqual(suggestions(pages, 'Reader', 'Unlinked note keyword'), [
    'Unlinked note keyword: GUIDE',
    'Unlinked note keyword: GUIDE => Policy(Reference)',
    'Unlinked note keyword: 별도 안내 => Other(Reference)',
  ]);
});

test('destinations in different parent sections remain separate validation items', () => {
  const pages = [
    note(
      'Reference',
      renderer(
        '참조: [상태 안내](Policy.md?section=One#details) [상태 안내](Policy.md?section=Two#details)'
      )
    ),
    note(
      'Policy',
      renderer('# One\n\n## Details\n\n첫 기준.\n\n# Two\n\n## Details\n\n다른 기준.')
    ),
    note('Reader', '<p>상태 안내.</p>'),
  ];
  assert.deepEqual(suggestions(pages, 'Reader', 'Unlinked note keyword'), [
    'Unlinked note keyword: 상태 안내 => Policy ▶ details [One](Reference)',
    'Unlinked note keyword: 상태 안내 => Policy ▶ details [Two](Reference)',
  ]);
});

test('both validators deduplicate unknown links while keeping destinations and error types separate', () => {
  const pages = [
    note('Policy', renderer('# First\n\n기준.')),
    note(
      'Reader',
      renderer(
        '참조: [상태 안내](MissingOne.md) [상태 안내](MissingOne.md) [상태 안내](MissingTwo.md) ' +
          '[상태 안내](Policy.md#missing) [상태 안내](Policy.md#missing) [상태 안내](#missing) ' +
          '[별도 안내](MissingOne.md)'
      )
    ),
    note('AnotherReader', renderer('참조: [상태 안내](MissingOne.md)')),
  ];
  for (const records of [getData(1, notebookId++, pages, []), getValidationData(pages, [])]) {
    const unknown = (title) =>
      records
        .filter((record) => record.title === title)
        .flatMap((record) => record.subtitles.filter((s) => s.startsWith('Unknown')));
    assert.deepEqual(
      unknown('Reader').sort(),
      [
        'Unknown note link(MissingOne)',
        'Unknown note link(MissingTwo)',
        'Unknown paragraph link(Policy ▶ missing)',
        'Unknown paragraph link(Reader ▶ missing)',
      ].sort()
    );
    assert.deepEqual(unknown('AnotherReader'), ['Unknown note link(MissingOne)']);
  }
});

test('graph validation filters resolved skeletons and reports remaining destinations separately', () => {
  const pages = [
    note('Empty', ''),
    note('Policy', '<p>기준.</p>'),
    note(
      'Reader',
      renderer(
        '참조: [상태 안내](Empty.md) [상태 안내](MissingOne.md) [상태 안내](MissingTwo.md) ' +
          '[상태 안내](Empty.md#missing) [상태 안내](Policy.md#missing)'
      )
    ),
  ];
  const nodes = pages.map(({ title }) => ({
    id: title,
    name: title,
    noteTitle: title,
    role: 'INSTANCE',
    instanceKind: 'NOTE',
  }));
  const result = evaluateKnowledgeGraphAxioms(
    nodes,
    [{ id: 'reference', type: 'REFERENCES', source: 'Reader', target: 'Empty' }],
    getValidationData(pages, [])
  );
  const messages = result.violations
    .filter((v) => v.type === 'REFERENTIAL_INTEGRITY')
    .map((v) => v.message);
  assert.equal(messages.length, 4);
  assert.ok(messages.some((message) => message.endsWith('Unknown note link(MissingOne)')));
  assert.ok(messages.some((message) => message.endsWith('Unknown note link(MissingTwo)')));
  assert.ok(
    messages.some((message) => message.endsWith('Unknown paragraph link(Empty ▶ missing)'))
  );
  assert.ok(
    messages.some((message) => message.endsWith('Unknown paragraph link(Policy ▶ missing)'))
  );
});

test('ordinary note titles still match, but not inside longer identifiers', () => {
  const pages = [
    note('REF-1001', '<p>기록 정책</p>'),
    note('Target', '<p>sample-gamma/REF-1001</p>'),
  ];
  assert.deepEqual(suggestions(pages, 'Target', 'Unlinked note keyword'), []);
  pages[1] = note('Target', '<p>관련 결정은 (REF-1001).</p>');
  assert.deepEqual(suggestions(pages, 'Target', 'Unlinked note keyword'), [
    'Unlinked note keyword: REF-1001',
  ]);
});

test('keyword extraction does not join separate blocks or deleted code into a new keyword', () => {
  for (const html of [
    '<p>REF-</p><p>1001</p>',
    '<p>REF-<code>other</code>1001</p>',
    '<p>REF-<a href="https://example.test">other</a>1001</p>',
  ]) {
    assert.deepEqual(
      suggestions(
        [note('REF-1001', '<p>정책</p>'), note('Target', html)],
        'Target',
        'Unlinked note keyword'
      ),
      [],
      html
    );
  }
});

test('generated journal folder links are not assessed as prose', () => {
  for (const hasEmptyFile of [false, true]) {
    const pages = ['sample-alpha', 'sample-beta', 'sample-gamma'].map((repository) =>
      note(`journal/${repository}/entry__ITEM-101`, '<p>내용을 확인했다.</p>')
    );
    if (hasEmptyFile) pages.push(note('journal', ''));
    generateVirtualFolderNotes(pages, 1);
    const folder = pages.find((page) => page.title === 'journal');
    assert.deepEqual(
      search.getLinks([folder], true).map((link) => link.title),
      ['journal/sample-alpha', 'journal/sample-beta', 'journal/sample-gamma']
    );
    assert.deepEqual(suggestions(pages, 'journal', 'Too high readability'), []);
    for (const repository of ['sample-alpha', 'sample-beta', 'sample-gamma']) {
      assert.deepEqual(suggestions(pages, `journal/${repository}`, 'Too high readability'), []);
    }
  }
});

test('generated folder links and their aliases produce neither unknown nor unlinked suggestions', () => {
  for (const hasEmptyFile of [false, true]) {
    const pages = [
      note('journal/Entry', '<p>예시 내용</p>'),
      note(
        'Reference',
        renderer(
          '[IndexAlias](journal.md)\n\n[SectionAlias](journal.md#missing-section)\n\njournal'
        )
      ),
      note('Reader', '<p>journal IndexAlias SectionAlias</p>'),
    ];
    if (hasEmptyFile) pages.push(note('journal', ''));
    generateVirtualFolderNotes(pages, 1);
    assert.equal(search.getLinks([pages[1]], true)[1].paragraph, 'missing-section');
    for (const title of ['Reference', 'Reader']) {
      assert.deepEqual(suggestions(pages, title, 'Unknown'), []);
      assert.deepEqual(suggestions(pages, title, 'Unlinked note keyword'), []);
    }
    assert.deepEqual(
      getValidationData(pages, []).flatMap((record) =>
        record.subtitles.filter((subtitle) => subtitle.startsWith('Unknown'))
      ),
      []
    );
  }
});

test('adding prose to a link-only index restores validation without a timestamp change', () => {
  const pages = [
    note('journal/Entry', '<p>예시 내용</p>'),
    note('Reference', renderer('참조: [IndexAlias](journal.md#missing-section)')),
    note('Reader', '<p>journal IndexAlias</p>'),
  ];
  generateVirtualFolderNotes(pages, 1);
  const id = notebookId++;
  const warnings = (notes) =>
    getData(1, id, notes, []).flatMap((record) =>
      record.subtitles.filter((subtitle) => /^(Unknown|Unlinked note keyword)/.test(subtitle))
    );
  assert.deepEqual(warnings(pages), []);
  const materialized = pages.map((page) =>
    page.title === 'journal'
      ? { ...page, description: page.description + '<p>직접 작성한 본문.</p>' }
      : page
  );
  assert.ok(warnings(materialized).some((warning) => warning.startsWith('Unknown paragraph link')));
  assert.ok(warnings(materialized).some((warning) => warning === 'Unlinked note keyword: journal'));
  assert.ok(
    warnings(materialized).some((warning) =>
      warning.startsWith('Unlinked note keyword: IndexAlias')
    )
  );
  assert.ok(
    getValidationData(materialized, []).some((record) =>
      record.subtitles.some((subtitle) => subtitle.startsWith('Unknown paragraph link'))
    )
  );
  assert.deepEqual(warnings(pages), []);
});

test('generated indexes are not validated while missing links from authored notes remain errors', () => {
  const pages = [
    note('journal/Entry', '<p>예시 내용</p>'),
    note('Reference', renderer('참조: [Missing](missing.md)')),
  ];
  generateVirtualFolderNotes(pages, 1);
  const withoutChild = pages.filter((page) => page.title !== 'journal/Entry');
  for (const records of [
    getData(1, notebookId++, withoutChild, []),
    getValidationData(withoutChild, []),
  ]) {
    assert.equal(
      records.some((record) => record.title === 'journal'),
      false
    );
    assert.ok(
      records.some(
        (record) =>
          record.title === 'Reference' &&
          record.subtitles.some((subtitle) => subtitle.startsWith('Unknown note link'))
      )
    );
  }
});

test('link-only indexes with formatted link labels are not prose', () => {
  const html =
    '<ul>' +
    ['sample-alpha', 'sample-beta', 'sample-gamma']
      .map(
        (repository) =>
          `<li><strong><a href="?title=journal%2F${repository}">journal/${repository}</a></strong></li>`
      )
      .join('') +
    '</ul>';
  assert.deepEqual(readability(html), []);
});

test('link-only indexes use the same policy without storage metadata, unlike empty or code-only notes', () => {
  const pages = [
    note('Index', '<ul><li><strong><a href="Entry.md">Entry</a></strong></li></ul>'),
    note('Entry', '<p>예시 내용</p>'),
    note('Empty', ''),
    note('Blank', '<p></p>'),
    note('Code', '<pre><code>example()</code></pre>'),
    note('Reader', '<p>Index IndexAlias</p>'),
    note(
      'Reference',
      renderer(
        '참조: [IndexAlias](Index.md#missing) [Empty](Empty.md) [Blank](Blank.md#missing) [Code](Code.md#missing)'
      )
    ),
  ];
  assert.deepEqual(suggestions(pages, 'Reader', 'Unlinked note keyword'), []);
  for (const records of [getData(1, notebookId++, pages, []), getValidationData(pages, [])]) {
    const unknown = records.flatMap((record) =>
      record.title === 'Reference'
        ? record.subtitles.filter((subtitle) => subtitle.startsWith('Unknown'))
        : []
    );
    assert.equal(unknown.length, 3);
    assert.ok(unknown.some((subtitle) => subtitle === 'Unknown note link(Empty)'));
    assert.ok(unknown.some((subtitle) => subtitle.startsWith('Unknown paragraph link(Blank')));
    assert.ok(unknown.some((subtitle) => subtitle.startsWith('Unknown paragraph link(Code')));
  }
});

test('real prose in journal and inline links still receives readability suggestions', () => {
  const pages = [
    note(
      'journal',
      '<p>' + '오늘 우리는 화면 동작을 함께 확인하고 '.repeat(8) + '결과를 기록했다.</p>'
    ),
    note('journal/sample-alpha/entry__ITEM-101', '<p>내용을 확인했다.</p>'),
  ];
  generateVirtualFolderNotes(pages, 1);
  assert.equal(suggestions(pages, 'journal', 'Too high readability').length, 1);
  assert.equal(
    readability(
      '<p>We reviewed <a href="?title=Reference">' +
        'the code and the page before the team will finish the work '.repeat(8) +
        '</a> before release.</p>'
    ).length,
    1
  );
});

test('long prose still triggers readability suggestions', () => {
  assert.equal(
    readability('<p>' + '오늘 우리는 화면 동작을 함께 확인하고 '.repeat(8) + '결과를 기록했다.</p>')
      .length,
    1
  );
  assert.equal(
    readability(
      '<p>' + 'The team will review the code and check the page '.repeat(8) + 'before release.</p>'
    ).length,
    1
  );
  assert.equal(
    readability('오늘 우리는 화면 동작을 함께 확인하고 '.repeat(8) + '결과를 기록했다.').length,
    1
  );
});

test('empty visible content remains consistent between edit suggestions and graph validation', () => {
  for (const html of ['<p></p>', '<p> </p>', '<p><code>identifier</code></p>']) {
    const pages = [note('Target', html)];
    assert.deepEqual(suggestions(pages, 'Target', 'Isolated note'), []);
    assert.deepEqual(
      getValidationData(pages, []).flatMap((record) => record.subtitles),
      []
    );
  }
});

test('suggestions refresh when local file contents change without a modification time change', () => {
  const pages = [
    note('REF-1001', '<p>기록 정책</p>'),
    note(
      'Target',
      '<p>REF-1001 ' + '오늘 우리는 화면 동작을 함께 확인하고 '.repeat(8) + '결과를 기록했다.</p>'
    ),
  ];
  const id = notebookId++;
  const warnings = (notes) =>
    getData(1, id, notes, []).flatMap((record) =>
      record.title === 'Target'
        ? record.subtitles.filter((subtitle) =>
            /^(Unlinked note keyword|Too high readability)/.test(subtitle)
          )
        : []
    );
  assert.equal(warnings(pages).length, 2);
  const changed = [pages[0], { ...pages[1], description: '<p>검토를 마쳤다.</p>' }];
  assert.deepEqual(warnings(changed), []);
  assert.equal(warnings(pages).length, 2);
});
