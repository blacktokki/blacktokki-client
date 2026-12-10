const markdownIt = require('markdown-it');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const loadTs = require('./loadTs.cjs');
const { extractDates } = loadTs('../timeline/TimerTag.tsx');
const { discoverTemplates } = loadTs('discovery.ts');
const { nameGroups } = loadTs('titleGrouping.ts');
const {
  extractStructure,
  inferTemplate,
  commonBlockIds,
  toggleBlock,
  renderTemplate,
  suggestTemplateGroups,
} = loadTs('inference.ts');
const {
  templateVariables,
  fillTemplate,
  exportTemplate,
  importTemplate,
  validNoteTitle,
  templateScope,
} = loadTs('template.ts');
const note = (title, body) => ({
  title,
  description: `<h1>${title.split('/').at(-1)}</h1>${body}`,
});

test('infers headings, fields, lists and optional sections without copying source values', () => {
  const first = note(
    'Meetings/June',
    '<div class="yaml-frontmatter" data-yaml="SECRET"><h2>Private metadata</h2></div><ul><li>Date: 2026-06-01</li><li>Author: Alice</li></ul><h2>Agenda</h2><ul><li>Confidential launch</li></ul><h2>Actions</h2><ol><li>Buy equipment</li></ol>'
  );
  const second = note(
    'Meetings/July',
    '<ul><li>Date: 2026-07-01</li><li>Author: Bob</li></ul><h2>Agenda</h2><ul><li>Salary changes</li></ul><h2>Risks</h2><p>Secret risk</p><h2>Actions</h2><ol><li>Call supplier</li></ol>'
  );
  const draft = inferTemplate([first, second]);
  assert.equal(draft.blocks.find((block) => block.label === 'Agenda').sources.length, 2);
  const optional = draft.blocks.find((block) => block.label === 'Risks');
  assert.equal(optional.sources.length, 1);
  const ids = commonBlockIds(draft);
  assert.ok(!ids.includes(optional.id));
  let markdown = renderTemplate(draft, ids);
  assert.match(markdown, /- Date: \{\{Date\}\}/);
  assert.match(markdown, /1\. \{\{Items \(2\)\}\}/);
  assert.doesNotMatch(markdown, /Alice|Bob|Confidential|Salary|2026-|metadata|SECRET|Risks/);
  markdown = renderTemplate(draft, toggleBlock(draft, ids, optional.id));
  assert.ok(markdown.indexOf('## Agenda') < markdown.indexOf('## Risks'));
  assert.ok(markdown.indexOf('## Risks') < markdown.indexOf('## Actions'));
  assert.equal(new Set(templateVariables(markdown)).size, templateVariables(markdown).length);
});

test('extracts each hard-break field while excluding values, URLs, code and diagram lines', () => {
  const body = (person, state) =>
    '<p><strong>Owner:</strong> ' +
    person +
    '<br>State：' +
    state +
    '<br>https://private.example/secret</p>' +
    '<ul><li>Due: private date<br>Reviewer: secret reviewer</li></ul>' +
    '<pre><code>Code: secret<br>Ignored: secret</code></pre>' +
    '<p>sequenceDiagram<br>A-&gt;&gt;B: private message<br>Note over B: confidential</p>';
  const sources = [note('One', body('Alice', 'Done')), note('Two', body('Bob', 'Open'))];
  const fields = extractStructure(sources[0]).filter((block) => block.kind === 'field');
  assert.deepEqual(
    fields.map((field) => field.label),
    ['Owner', 'State', 'Due', 'Reviewer']
  );
  const draft = inferTemplate(sources);
  const markdown = renderTemplate(draft, commonBlockIds(draft));
  assert.match(markdown, /- Owner: \{\{Owner\}\}[\s\S]*- State: \{\{State\}\}/);
  assert.match(markdown, /- Due: \{\{Due\}\}[\s\S]*- Reviewer: \{\{Reviewer\}\}/);
  assert.doesNotMatch(markdown, /Alice|Bob|Done|Open|private|secret|confidential|Ignored|diagram/);
});

test('keeps heading ancestry, disambiguates repeated labels and removes descendants together', () => {
  const body =
    '<h2>Project A</h2><h3>Details</h3><p>secret A</p><h2>Project B</h2><h3>Details</h3><p>secret B</p>';
  const draft = inferTemplate([note('one', body), note('two', body)]);
  const details = draft.blocks.filter((block) => block.label === 'Details');
  assert.equal(details.length, 2);
  assert.notEqual(details[0].id, details[1].id);
  const a = draft.blocks.find((block) => block.label === 'Project A');
  const ids = toggleBlock(draft, commonBlockIds(draft), a.id);
  const markdown = renderTemplate(draft, ids);
  assert.doesNotMatch(markdown, /Project A|secret/);
  assert.match(markdown, /## Project B\n\n\{\{Project B\}\}\n\n### Details/);
});

test('section numbering and Korean spacing variants share structure', () => {
  const sources = [
    {
      title: 'Docs/서비스 설치',
      description:
        '<h1>서비스 설치</h1><h2>1.기능 정의</h2><p>작성일: Secret date</p><h2>2. 변경 내용</h2><p>상태: private result</p>',
    },
    note(
      'Docs/다른 문서',
      '<h2>기능정의</h2><p>작성일: another date</p><h2>변경내용</h2><p>상태: other result</p>'
    ),
  ];
  const draft = inferTemplate(sources);
  assert.equal(draft.titleHeading.sources.length, 2);
  assert.ok(
    draft.blocks
      .filter((block) => ['heading', 'field'].includes(block.kind))
      .every((block) => block.sources.length === 2)
  );
  const markdown = renderTemplate(draft, commonBlockIds(draft));
  assert.match(markdown, /^# \{\{title\}\}/);
  assert.match(markdown, /1\.기능 정의/);
  assert.doesNotMatch(markdown, /서비스 설치|Secret|private|another date|other result/);
});

test('fullwidth characters and emoji differences keep distinct structures', () => {
  const draft = inferTemplate([
    note('one', '<h2>ＡＢＣ</h2><h2>❗️ 기능</h2><h2>🚀 상태</h2>'),
    note('two', '<h2>ABC</h2><h2>기능</h2><h2>🌟 상태</h2>'),
  ]);
  const headings = draft.blocks.filter((block) => block.kind === 'heading');
  assert.equal(headings.length, 6);
  assert.ok(headings.every((block) => block.sources.length === 1));
  const fullwidth = extractStructure({
    title: 'Docs/서비스／설치',
    description: '<h1>서비스/설치</h1><h2>２０２６년</h2>',
  });
  assert.deepEqual(
    fullwidth.map((block) => block.label),
    ['서비스/설치', '２０２６년']
  );
  assert.ok(fullwidth.every((block) => block.kind === 'heading'));
});

test('decoration-only and numeric version headings keep their distinct identities', () => {
  const blocks = extractStructure({
    title: '🌟',
    description: '<h1>🚀</h1><h2>1.24.1</h2><h2>1.24.2</h2>',
  });
  assert.deepEqual(
    blocks.map((block) => block.label),
    ['🚀', '1.24.1', '1.24.2']
  );
  assert.equal(new Set(blocks.map((block) => block.id)).size, 3);
});

test('timeline month sections and standalone dates become editable placeholders', () => {
  const sources = [
    note('Annual one', '<h2>2025-04</h2><h3>계획</h3><p><strong>04/01</strong></p>'),
    note('Annual two', '<h2>2026-05</h2><h3>계획</h3><p><strong>05/01</strong></p>'),
  ];
  const draft = inferTemplate(sources);
  assert.equal(
    draft.blocks.filter((block) => block.kind === 'date' && block.sources.length === 2).length,
    2
  );
  const markdown = renderTemplate(draft, commonBlockIds(draft), '날짜');
  assert.match(markdown, /## \{\{ 날짜 \}\}/);
  assert.match(markdown, /\*\*\{\{ 날짜 \(2\) \}\}\*\*/);
  assert.doesNotMatch(markdown, /2025|2026|２０２６/);
  const unsupported = extractStructure(
    note('Other', '<p>2026년</p><p>2026년 5월</p><p>0000년</p><p>v2026.04</p>')
  );
  assert.ok(!unsupported.some((block) => block.kind === 'date'));
});

test('standalone body date formats use the actual timeline parser', () => {
  const cases = [
    ['2026-11-25', true],
    ['2026/11/25', true],
    ['11/25', true],
    ['2026-11', true],
    ['2026-11-25/2026-11-26', true],
    ['2026/11/25 ~ 2026/11/26', true],
    ['11/25 ~ 11/26', true],
    // Reuse the parser's current behavior, including its lack of calendar validation.
    ['2026-02-30', true],
    ['2026-13', true],
    ['2026-1-5', false],
    ['2026/1/5', false],
    ['2026/11-25', false],
    ['11-25', false],
    ['2026년', false],
    ['2026년 11월 25일', false],
    ['2026. 1. 5.', false],
  ];
  for (const [label, supported] of cases) {
    const matches = extractDates(label);
    assert.equal(
      matches.some((match) => match.index === 0 && match.text === label),
      supported
    );
    const standalone = extractStructure(note('Example', `<h2>${label}</h2><p>${label}</p>`));
    assert.equal(
      standalone.filter((block) => block.kind === 'date').length,
      supported ? 2 : 0,
      label
    );
    const [topic] = extractStructure(note('Example', `<h2>${label} Private task</h2>`));
    assert.equal(topic.kind, 'heading', label);
    assert.equal(topic.headingPattern, undefined, 'One note cannot establish common heading text');
  }
  for (const label of ['Work 2026-11-25', '2026-11-25작업', '2026-11-25/작업']) {
    const [block] = extractStructure(note('Example', `<h2>${label}</h2>`));
    assert.equal(block.kind, 'heading', label);
  }
});

test('complete timeline ranges stay in one date field and retain dated topic ancestry', () => {
  const body = (range, topic) =>
    `<h2>${range}</h2><h3>Plan</h3><h2>${range} ${topic}</h2><h3>Result</h3>`;
  const draft = inferTemplate([
    note('One', body('2026/11/25 ~ 2026/11/26', 'Private task')),
    note('Two', body('2026-12-01/2026-12-02', 'Other task')),
  ]);
  const dates = draft.blocks.filter((block) => block.kind === 'date' || block.headingPattern);
  assert.deepEqual(
    dates.map((block) => !!block.headingPattern),
    [false, true]
  );
  assert.ok(dates.every((block) => block.sources.length === 2));
  assert.deepEqual(
    draft.blocks
      .filter((block) => block.kind === 'heading' && !block.headingPattern)
      .map((block) => block.parentId),
    dates.map((block) => block.id)
  );
  const markdown = renderTemplate(draft, commonBlockIds(draft), '날짜');
  assert.match(markdown, /## \{\{ 날짜 \}\}\n\n### Plan/);
  assert.match(markdown, /## \{\{ 날짜 \(2\) \}\} \{\{ Keyword \}\} task[\s\S]*### Result/);
  assert.doesNotMatch(markdown, /2026|Private|Other task|~/);
  const roundTrip = extractStructure({
    title: '{{title}}',
    description: new markdownIt().render(markdown),
  });
  assert.deepEqual(
    roundTrip
      .filter((block) => block.kind === 'date' || block.headingPattern)
      .map((block) => !!block.headingPattern),
    [false, true]
  );
});

const tableBody = (value, extra = '') =>
  `<table><tbody><tr><th>Category</th><th>Content</th><th>Decision</th></tr><tr><td>Weekly work</td><td>${value}</td><td>Approved</td></tr><tr><td>Deployments</td><td><table><tbody><tr><th>This week</th><th>Next week</th></tr><tr><td>private issue</td><td>private release</td></tr></tbody></table></td><td>secret feedback</td></tr>${extra}</tbody></table>`;

test('infers Confluence-style tables, stable row labels and nested tables without historical cell values', () => {
  const draft = inferTemplate([
    note('one', tableBody('secret customer')),
    note(
      'two',
      tableBody('another secret', '<tr><td>Special topic</td><td>private</td><td>private</td></tr>')
    ),
  ]);
  const rows = draft.blocks.filter((block) => block.kind === 'row');
  assert.equal(rows.find((row) => row.label === 'Weekly work').sources.length, 2);
  const markdown = renderTemplate(draft, commonBlockIds(draft));
  assert.match(markdown, /\| Category \| Content \| Decision \|/);
  assert.match(markdown, /\| Weekly work \| \{\{Weekly work · Content\}\}/);
  assert.match(markdown, /\*\*Deployments\*\*\n\n\| This week \| Next week \|/);
  assert.doesNotMatch(
    markdown,
    /secret customer|another secret|Approved|private release|secret feedback|Special topic/
  );
  assert.equal(new markdownIt().render(markdown).match(/<table>/g).length, 2);
});

test('detects escaped raw HTML tables from the app Markdown importer while excluding code examples', () => {
  const renderer = new markdownIt();
  const content =
    '# note\n\n' +
    tableBody('private') +
    '\n\n```html\n<table><tr><th>Code</th><th>Example</th></tr></table>\n```';
  const structure = extractStructure({ title: 'note', description: renderer.render(content) });
  assert.ok(structure.some((block) => block.kind === 'table' && block.columns[0] === 'Category'));
  assert.ok(!structure.some((block) => block.label.includes('Code')));
});

test('table column names require th cells even when td content is emphasized', () => {
  const structure = extractStructure(
    note('One', '<table><tr><td><strong>Case</strong></td><td><b>Expected</b></td></tr></table>')
  );
  assert.deepEqual(structure.find((block) => block.kind === 'table').columns, [
    'Column 1',
    'Column 2',
  ]);
});

test('keeps changing standalone dates between repeated scrum tables as separate ordered placeholders', () => {
  const table =
    '<table><tr><th>Name</th><th>Work</th></tr><tr><td>Work item</td><td>private task</td></tr></table>';
  const body = (first, second) =>
    `<p><strong>${first}</strong></p>${table}<p><strong>${second}</strong></p>${table}`;
  const draft = inferTemplate([
    note('Scrum/Week 1', body('05/25 월', '05/26 화')),
    note('Scrum/Week 2', body('06/01 월', '06/02 화')),
  ]);
  const dates = draft.blocks.filter((block) => block.kind === 'date');
  assert.equal(dates.length, 2);
  assert.ok(dates.every((block) => block.sources.length === 2 && block.label === 'Date'));
  const markdown = renderTemplate(draft, commonBlockIds(draft), '날짜');
  assert.match(markdown, /\*\*\{\{ 날짜 \}\}\*\*/);
  assert.match(markdown, /\*\*\{\{ 날짜 \(2\) \}\}\*\*/);
  assert.doesNotMatch(markdown, /05\/25|05\/26|06\/01|06\/02|private task/);
  const roundTrip = extractStructure({
    title: '{{title}}',
    description: new markdownIt().render(markdown),
  });
  assert.deepEqual(
    roundTrip.filter((block) => ['date', 'table'].includes(block.kind)).map((block) => block.kind),
    ['date', 'table', 'date', 'table']
  );
  assert.equal(new markdownIt().render(markdown).match(/<table>/g).length, 2);
});

test('date headings retain section ancestry while historical dates become placeholders', () => {
  const body = (first, second) =>
    `<h2>${first}</h2><h3>Tasks</h3><ul><li>private first</li></ul><h2>${second}</h2><h3>Tasks</h3><ul><li>private second</li></ul>`;
  const draft = inferTemplate([
    note('One', body('2026-05-25 (Mon)', '2026/05/26 화요일')),
    note('Two', body('2026-06-01 (Monday)', '2026/06/02 화요일')),
  ]);
  const markdown = renderTemplate(draft, commonBlockIds(draft));
  assert.match(markdown, /## \{\{ Date \}\}\n\n### Tasks/);
  assert.match(markdown, /## \{\{ Date \(2\) \}\}\n\n### Tasks/);
  assert.doesNotMatch(markdown, /2026|private/);
  const dates = draft.blocks.filter((block) => block.kind === 'date');
  assert.equal(dates.length, 2);
  assert.ok(dates.every((block) => block.sources.length === 2));
  assert.deepEqual(
    draft.blocks.filter((block) => block.kind === 'heading').map((block) => block.parentId),
    dates.map((block) => block.id)
  );
});

test('date detection follows timeline parsing and excludes prose, code and table cell values', () => {
  const structure = extractStructure(
    note(
      'Example',
      '<p>02/29 목</p><p>2024/02/29 Thursday</p><p>6월 2일 화</p>' +
        '<p>2026-02-29</p><p>02-30</p><p>13-25</p><p>Version 1.2</p><p>Release on 05-25 Monday</p>' +
        '<pre><code>2026-05-25</code></pre><p><code>2026-05-25</code></p>' +
        '<table><tr><th>Name</th><th>Date</th></tr><tr><td>Entry</td><td>2026-05-25</td></tr></table>'
    )
  );
  assert.equal(structure.filter((block) => block.kind === 'date').length, 3);
  assert.ok(
    structure.filter((block) => block.kind === 'date').every((block) => block.label === 'Date')
  );
});

test('all supported groups remain available beyond the former twelve-group cutoff', () => {
  const sources = Array.from({ length: 15 }, (_, index) => [
    note(`Category ${index}/One`, `<h2>Topic ${index}</h2><h2>Action ${index}</h2>`),
    note(`Category ${index}/Two`, `<h2>Topic ${index}</h2><h2>Action ${index}</h2>`),
  ]).flat();
  const groups = suggestTemplateGroups(sources);
  assert.equal(groups.length, 15);
  assert.equal(new Set(groups.flatMap((group) => group.notes.map((note) => note.title))).size, 30);
});

test('decodes structural entities, normalizes Korean and numbered headings, ignores executable content', () => {
  const draft = inferTemplate([
    note(
      'a',
      '<script><h2>Fake</h2></script><h2>1. 상태&nbsp;&amp;&nbsp;검토</h2><p><strong>작성자</strong>: secret</p>'
    ),
    note('b', '<h2>2. 상태 &amp; 검토</h2><p>작성자: secret2</p>'),
  ]);
  assert.equal(draft.blocks.find((block) => block.kind === 'heading').sources.length, 2);
  assert.match(renderTemplate(draft, commonBlockIds(draft)), /작성자/);
  assert.ok(!draft.blocks.some((block) => block.label === 'Fake'));
});

test('deduplicates source notes by normalized title and requires two distinct examples', () => {
  assert.throws(
    () =>
      inferTemplate([
        note('한글', '<h2>Summary</h2>'),
        note('한글'.normalize('NFD'), '<h2>Summary</h2>'),
      ]),
    /at least two/
  );
  assert.throws(() => inferTemplate([]), /at least two/);
});

test('handles unstructured prose honestly without inventing structural items', () => {
  const draft = inferTemplate([
    note('a', '<p>Long text with no structure</p>'),
    note('b', '<p>Another piece of prose</p>'),
  ]);
  assert.equal(draft.blocks.length, 0);
  assert.deepEqual(
    suggestTemplateGroups([note('a', '<p>text</p>'), note('b', '<p>other</p>')]),
    []
  );
});

test('groups by structure across arbitrary paths and document domains, tolerating optional sections', () => {
  const body = '<h2>Hypothesis</h2><p>secret</p><h2>Method</h2><p>secret</p><h2>Result</h2>';
  const notes = [
    note('Science/First', body),
    note('Archive/Second', body + '<h2>Appendix</h2>'),
    note('Other/Work', '<h2>Agenda</h2><h2>Actions</h2>'),
    note('Other/Work2', '<h2>Agenda</h2><h2>Actions</h2>'),
  ];
  const groups = suggestTemplateGroups(notes);
  assert.equal(groups.length, 2);
  assert.ok(
    groups.some(
      (group) => group.notes.map((item) => item.title).join(',') === 'Science/First,Archive/Second'
    )
  );
  assert.ok(
    suggestTemplateGroups([note('a', tableBody('one')), note('b', tableBody('two'))]).length
  );
});

test('review and rendering stay valid when examples reorder sections', () => {
  const draft = inferTemplate([
    note('a', '<h2>First</h2><h2>Second</h2>'),
    note('b', '<h2>Second</h2><h3>Extra</h3><h2>First</h2>'),
  ]);
  const second = draft.blocks.find((block) => block.label === 'Second');
  const extra = draft.blocks.find((block) => block.label === 'Extra');
  const all = draft.blocks.map((block) => block.id);
  const ids = toggleBlock(draft, all, second.id);
  assert.ok(!ids.includes(extra.id));
  assert.doesNotMatch(renderTemplate(draft, ids), /Second|Extra/);
});

test('consistent heading hierarchies group notes despite unrelated field and table layouts', () => {
  const sources = [
    note(
      'Plans/One',
      '<h2>Plan</h2><h3>Steps</h3><p>Owner: Alice</p><p>Deadline: tomorrow</p><table><tr><th>Task</th><th>Result</th></tr></table>'
    ),
    note(
      'Plans/Two',
      '<h2>Plan</h2><h3>Steps</h3><p>Cost: secret</p><p>Scope: secret</p><table><tr><th>Milestone</th><th>Status</th></tr></table>'
    ),
  ];
  const [group] = suggestTemplateGroups(sources);
  assert.deepEqual(
    group.notes.map((note) => note.title),
    ['Plans/One', 'Plans/Two']
  );
  const draft = inferTemplate(group.notes);
  const markdown = renderTemplate(draft, commonBlockIds(draft));
  assert.match(markdown, /## Plan[\s\S]*### Steps/);
  assert.doesNotMatch(markdown, /Owner|Deadline|Cost|Scope|Alice|secret|Task|Milestone/);
});

test('repeated copies of one heading retain distinct slots without inventing support from a single note', () => {
  const sources = [
    note('One', '<h2>Entry</h2><p>Owner: Alice</p><h2>Entry</h2><p>Due: tomorrow</p>'),
    note('Two', '<h2>Entry</h2><p>Cost: secret</p><h2>Entry</h2><p>Scope: secret</p>'),
  ];
  const [group] = suggestTemplateGroups(sources);
  assert.equal(group.notes.length, 2);
  const draft = inferTemplate(group.notes);
  const markdown = renderTemplate(draft, commonBlockIds(draft));
  assert.equal(markdown.match(/## Entry/g).length, 2);
  assert.match(markdown, /\{\{Entry\}\}/);
  assert.match(markdown, /\{\{Entry \(2\)\}\}/);
  assert.deepEqual(suggestTemplateGroups(sources.slice(0, 1)), []);
});

test('heading matching requires two shared occurrences, respects ancestry and rejects weak chains', () => {
  const fields = (index) => `<p>Field ${index}: secret</p><p>Other ${index}: secret</p>`;
  assert.deepEqual(
    suggestTemplateGroups([
      note('One', '<h2>Attachments</h2>' + fields(1)),
      note('Two', '<h2>Attachments</h2>' + fields(2)),
    ]),
    []
  );
  assert.deepEqual(
    suggestTemplateGroups([
      note('One', '<h2>A</h2><h3>B</h3><h2>C</h2>' + fields(1)),
      note('Two', '<h2>A</h2><h2>B</h2><h3>C</h3>' + fields(2)),
    ]),
    []
  );
  const sources = [
    note('A', '<h2>First</h2><h2>Second</h2>' + fields(1)),
    note('B', '<h2>First</h2><h2>Second</h2><h2>Third</h2>' + fields(2)),
    note('C', '<h2>Second</h2><h2>Third</h2>' + fields(3)),
  ];
  const groups = suggestTemplateGroups(sources);
  assert.equal(groups.length, 1);
  assert.deepEqual(
    groups[0].notes.map((note) => note.title),
    ['A', 'B']
  );
});

test('portable templates omit provenance and bind repeated variables in one pass', () => {
  const template = {
    id: 'id',
    name: 'Meeting',
    markdown: '# {{title}}\n{{ name }} / {{name}} / {{empty}}',
    sourceTitles: ['Private/Example'],
    updatedAt: 'now',
  };
  const json = exportTemplate(template);
  assert.doesNotMatch(json, /Private|sourceTitles|updatedAt|"id"/);
  assert.deepEqual(importTemplate(json), { name: template.name, markdown: template.markdown });
  assert.equal(
    fillTemplate(template.markdown, { title: 'New', name: '{{title}}', empty: '' }),
    '# New\n{{title}} / {{title}} / {{empty}}'
  );
  assert.equal(
    fillTemplate('{{constructor}} / {{__proto__}}', {}),
    '{{constructor}} / {{__proto__}}'
  );
  assert.throws(() => importTemplate('{"version":2,"name":"n","markdown":"m"}'), /Invalid/);
  assert.throws(() => importTemplate('{"version":1,"name":{},"markdown":"m"}'), /Invalid/);
  assert.throws(() => importTemplate('{"version":1,"name":"n","markdown":""}'), /Invalid/);
});

test('validates portable paths and scopes local, online, notebooks and privacy independently', () => {
  for (const title of ['Notes/Weekly meeting', '독서/책 이름', 'Meeting'])
    assert.equal(validNoteTitle(title), true, title);
  for (const title of [
    '',
    '../outside',
    'a/../b',
    '/absolute',
    'a//b',
    'a\\b',
    'a/.',
    'CON',
    'a/NUL.md',
    'trailing.',
    ' leading',
    'a\nname',
  ])
    assert.equal(validNoteTitle(title), false, title);
  assert.equal(
    new Set([
      templateScope(true, undefined, 1, false),
      templateScope(true, undefined, 2, false),
      templateScope(true, undefined, 1, true),
      templateScope(false, 1, 1, false),
      templateScope(false, 2, 1, false),
    ]).size,
    5
  );
});

const headingRenderer = new markdownIt();
const patternSection = (heading) =>
  `<h2>${heading}</h2><p>Private summary</p><h3>Changes</h3><p>Secret changes</p>` +
  '<h3>Validation</h3><p>Confidential result</p>';

test('multiple changing topics retain a date field and one keyword span across repeated comparisons', () => {
  const sources = [
    '2030-04-08 정원 물주기 계획',
    '2030-04-15 책장 정리 기록',
    '2030-04-18 사진 모음 분류 결과 확인',
  ].map((heading, index) => note(`Note ${index}`, patternSection(heading)));
  const [template] = discoverTemplates(sources, '날짜');
  assert.match(template.markdown, /## \{\{ 날짜 \}\} \{\{ Keyword \}\}\n/);
  assert.doesNotMatch(template.markdown, /2030|정원|책장|사진|Keyword \(2\)/);
  assert.equal(discoverTemplates([...sources].reverse(), '날짜')[0].markdown, template.markdown);
});

for (const [left, right, expected] of [
  ['2026-11-25 주간 회의', '2026-12-02 주간 회의', '{{ 날짜 }} 주간 회의'],
  ['주간 회의 (2026-11-25)', '주간 회의 (2026-12-02)', '주간 회의 ({{ 날짜 }})'],
  ['보고서 고객A 버전1', '보고서 고객B 버전2', '보고서 고객{{ Keyword }} 버전{{ Number }}'],
  ['작업 알파 결과', '작업 베타 결과', '작업 {{ Keyword }} 결과'],
]) {
  test(`discovers shared heading text: ${expected}`, () => {
    const sources = [note('One', patternSection(left)), note('Two', patternSection(right))];
    const before = JSON.stringify(sources);
    const templates = discoverTemplates(sources, '날짜');
    assert.equal(templates.length, 1);
    const [template] = templates;
    assert.ok(template.markdown.includes('## ' + expected));
    assert.match(template.markdown, /### Changes[\s\S]*### Validation/);
    assert.doesNotMatch(template.markdown, /Private|Secret|Confidential/);
    assert.deepEqual(template.sourceTitles, ['One', 'Two']);
    assert.equal(discoverTemplates([...sources].reverse(), '날짜')[0].markdown, template.markdown);
    assert.equal(JSON.stringify(sources), before);
  });
}

test('ranges in the middle of headings stay atomic and both date fields can be filled', () => {
  const sources = [
    note('One', patternSection('일정 2026/11/25 ~ 2026/11/26 확인 2026-11-27')),
    note('Two', patternSection('일정 2026-12-01/2026-12-02 확인 2026-12-03')),
  ];
  const [template] = discoverTemplates(sources, '날짜');
  assert.match(template.markdown, /## 일정 \{\{ 날짜 \}\} 확인 \{\{ 날짜 \(2\) \}\}/);
  assert.doesNotMatch(template.markdown, /2026|~/);
  const filled = fillTemplate(template.markdown, {
    title: 'Three',
    날짜: '12/10 ~ 12/11',
    '날짜 (2)': '2026-12-12',
    Content: 'New summary',
    Changes: 'New change',
    Validation: 'Passed',
  });
  assert.match(headingRenderer.render(filled), /<h2>일정 12\/10 ~ 12\/11 확인 2026-12-12<\/h2>/);
  assert.match(filled, /New summary[\s\S]*New change[\s\S]*Passed/);
  assert.equal(templateVariables(filled).length, 0);
  const roundTrip = extractStructure({
    title: '{{title}}',
    description: headingRenderer.render(template.markdown),
  });
  assert.equal(roundTrip.filter((block) => block.headingPattern).length, 1);
});

test('repeated generalized headings keep separate inputs and their own descendants', () => {
  const sources = [
    note('One', patternSection('2026-11-25 회의') + patternSection('2026-11-26 회의')),
    note('Two', patternSection('2026-12-01 회의') + patternSection('2026-12-02 회의')),
  ];
  const draft = inferTemplate(sources);
  const headings = draft.blocks.filter((block) => block.headingPattern);
  assert.equal(headings.length, 2);
  assert.notEqual(headings[0].id, headings[1].id);
  assert.deepEqual(
    draft.blocks.filter((block) => block.label === 'Changes').map((block) => block.parentId),
    headings.map((block) => block.id)
  );
  const markdown = renderTemplate(draft, commonBlockIds(draft));
  assert.match(markdown, /## \{\{ Date \}\} 회의[\s\S]*## \{\{ Date \(2\) \}\} 회의/);
  const variables = templateVariables(markdown);
  assert.equal(new Set(variables).size, variables.length);
});

test('fixed heading text and values stay literal across notes with the same heading', () => {
  const draft = inferTemplate([
    note('One', patternSection('고객A 버전1')),
    note('Two', patternSection('고객A 버전1')),
  ]);
  assert.ok(draft.blocks.every((block) => !block.headingPattern));
  assert.match(renderTemplate(draft, commonBlockIds(draft)), /## 고객A 버전1/);
});

test('different parents, different child structures and leaf topics cannot establish heading patterns', () => {
  const pairs = [
    [
      '<h2>Design</h2><h3>작업 알파 결과</h3><h4>Details</h4>',
      '<h2>Validation</h2><h3>작업 베타 결과</h3><h4>Details</h4>',
    ],
    [
      '<h2>2026-11-25 작업</h2><h3>Budget</h3><h3>Owners</h3>',
      '<h2>2026-12-01 작업</h2><h3>Evidence</h3><h3>Conclusion</h3>',
    ],
    ['<h2>작업 알파 결과</h2><p>private</p>', '<h2>작업 베타 결과</h2><p>other</p>'],
  ];
  for (const [left, right] of pairs) {
    const draft = inferTemplate([note('One', left), note('Two', right)]);
    assert.ok(draft.blocks.every((block) => !block.headingPattern));
  }
  const fixed = patternSection('설계') + patternSection('검증');
  const draft = inferTemplate([note('One', fixed), note('Two', fixed)]);
  assert.ok(draft.blocks.every((block) => !block.headingPattern));
  assert.match(renderTemplate(draft, commonBlockIds(draft)), /## 설계[\s\S]*## 검증/);
});

test('generic name comparisons use timeline date spans without splitting slash dates as paths', () => {
  for (const [left, right] of [
    ['2026-11', '2026-12'],
    ['11/25', '12/01'],
    ['2026/11/25 ~ 2026/11/26', '2026-12-01/2026-12-02'],
    ['2026-02-30', '2026-02-31'],
  ]) {
    assert.equal(extractDates(left)[0].text, left);
    const groups = nameGroups(
      [
        { title: 'One', label: `회의 (${left})` },
        { title: 'Two', label: `회의 (${right})` },
      ],
      [],
      { date: 'Date', number: 'Number', keyword: 'Keyword' },
      { getName: (source) => source.label }
    );
    assert.equal(groups.length, 1);
    assert.equal(groups[0].pattern, '회의 ({{ Date }})');
  }
});
