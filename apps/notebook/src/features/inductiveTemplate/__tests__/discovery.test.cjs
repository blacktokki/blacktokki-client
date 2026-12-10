const markdownIt = require('markdown-it');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const loadTs = require('./loadTs.cjs');
const inference = loadTs('inference.ts');
const titleGrouping = loadTs('titleGrouping.ts');
const discoveryDependencies = { './inference': inference, './titleGrouping': titleGrouping };
const { discoverTemplates, templateNotes } = loadTs('discovery.ts', discoveryDependencies);
const { fillTemplate } = loadTs('template.ts');
const note = (title, body) => ({
  title,
  description: '<h1>' + title.split('/').at(-1) + '</h1>' + body,
});

test('synthetic document titles and dated journal topics retain their shared nested format', () => {
  const { renderer } = loadTs('../../../../../packages/blacktokki-editor/src/lib/markdown.ts');
  const sources = [1, 2, 3].map((index) => ({
    title: `journal/samples/entry__ITEM-${index}`,
    description: renderer(
      `---\nfixture_stats:\n  sessions: ${index}\n---\n\n` +
        `# Journal: entry/ITEM-${index}\n\n` +
        `## 2030-04-0${index} 관찰 기록 ${index}\n\n` +
        'Secret summary\n\n### 관찰 내용\n\n- Confidential changes\n\n' +
        '### 확인 결과\n\n- Confidential outcome\n\n' +
        (index === 1 ? '### 개별 항목\n\nSecret detail' : '')
    ),
  }));
  const snapshot = JSON.stringify(sources);
  const [template] = discoverTemplates(sources, '날짜');
  assert.ok(template);
  assert.equal(template.name, 'journal · 관찰 내용 · 확인 결과');
  assert.deepEqual(
    template.sourceTitles,
    sources.map((source) => source.title)
  );
  assert.match(
    template.markdown,
    /^# \{\{title\}\}\n\n## \{\{ 날짜 \}\} 관찰 기록 \{\{ Number \}\}/
  );
  assert.match(template.markdown, /### 관찰 내용[\s\S]*### 확인 결과/);
  assert.doesNotMatch(
    template.markdown,
    /ITEM-|2030-|Private|Secret|Confidential|개별|fixture_stats/
  );
  assert.equal(
    inference
      .extractStructure({ title: '{{title}}', description: renderer(template.markdown) })
      .filter((block) => block.headingPattern).length,
    1
  );
  assert.equal(JSON.stringify(sources), snapshot);
});

test('different leading H1 document titles do not hide a shared outline when filenames differ', () => {
  const sources = [1, 2].map((index) => ({
    title: `catalog/entry-${index}`,
    description:
      `<h1>REF-${index} — Private subject ${index}</h1>` +
      '<h2>Context</h2><p>Secret evidence</p><h2>Decision</h2><h2>Consequences</h2>',
  }));
  const [template] = discoverTemplates(sources);
  assert.equal(template.name, 'catalog · Context · Decision · Consequences');
  assert.match(template.markdown, /^# \{\{title\}\}/);
  assert.doesNotMatch(template.markdown, /Private|Secret|REF-/);
  assert.deepEqual(discoverTemplates(sources.slice(0, 1)), []);
});

test('different document titles cannot join unrelated outlines or treat several H1s as one title', () => {
  const sources = [
    { title: 'One', description: '<h1>First subject</h1><h2>Plan</h2><h2>Budget</h2>' },
    { title: 'Two', description: '<h1>Second subject</h1><h2>Evidence</h2><h2>Results</h2>' },
  ];
  assert.deepEqual(discoverTemplates(sources), []);
  const sections = ['First', 'Second'].map((subject, index) => ({
    title: `File ${index}`,
    description: `<h1>${subject} subject</h1><h2>Plan</h2><h2>Budget</h2><h1>Appendix</h1>`,
  }));
  assert.doesNotMatch(
    inference.renderTemplate(inference.inferTemplate(sections), []),
    /\{\{title\}\}/
  );
});

test('similar-note discovery produces usable templates directly across folders and domains', () => {
  const sources = [
    note(
      'Meetings/One',
      '<p>Date: 2026-01-01</p><h2>Agenda</h2><p>Secret budget</p><h2>Actions</h2><p>Call Alice</p>'
    ),
    note(
      'Archive/Two',
      '<p>Date: 2026-02-02</p><h2>Agenda</h2><p>Private launch</p><h2>Actions</h2><p>Call Bob</p>'
    ),
    note(
      'Science/One',
      '<h2>Hypothesis</h2><p>Secret theory</p><h2>Result</h2><p>Private finding</p>'
    ),
    note(
      'Research/Two',
      '<h2>Hypothesis</h2><p>Other theory</p><h2>Result</h2><p>Other finding</p>'
    ),
  ];
  const snapshot = JSON.stringify(sources);
  const templates = discoverTemplates(sources);
  assert.equal(templates.length, 2);
  const meeting = templates.find((template) => template.name === 'Agenda · Actions');
  assert.deepEqual(meeting.sourceTitles, ['Meetings/One', 'Archive/Two']);
  assert.doesNotMatch(meeting.markdown, /2026-|Secret|Private|Alice|Bob/);
  const renderer = new markdownIt();
  const preview = renderer.render(meeting.markdown);
  assert.match(preview, /<h2>Agenda<\/h2>/);
  assert.match(preview, /\{\{Agenda\}\}/);
  const newNote = renderer.render(
    fillTemplate(meeting.markdown, {
      title: 'New meeting',
      Date: '2026-10-10',
      Agenda: 'Plan the release',
      Actions: 'Review results',
    })
  );
  assert.match(newNote, /<h1>New meeting<\/h1>/);
  assert.match(newNote, /Plan the release/);
  assert.doesNotMatch(newNote, /\{\{/);
  assert.equal(JSON.stringify(sources), snapshot);
});

test('identical bodies merge across folders and retain every source path without duplicates', () => {
  const body = '<h2>Agenda</h2><h2>Actions</h2>';
  const sources = [
    note('Teams/Weekly/Meeting 1', body),
    note('Archive/Meeting 1', body),
    note('Teams/Monthly/Meeting 2', body),
    note('Archive/Meeting 2', body),
    note('Root meeting', body),
    note('Other root meeting', body),
  ];
  const before = JSON.stringify(sources);
  const templates = discoverTemplates([...sources, sources[0]]);
  assert.equal(templates.length, 1);
  const [template] = templates;
  assert.equal(template.name, 'Agenda · Actions');
  assert.equal(template.folderName, undefined);
  assert.deepEqual(
    template.sourceTitles,
    sources.map((source) => source.title)
  );
  const tree = titleGrouping.groupNotePaths(templateNotes(template, sources));
  assert.deepEqual(
    tree.folders.map((folder) => folder.name),
    ['Archive', 'Teams']
  );
  assert.deepEqual(
    template.sourceTitles.filter((title) => title.startsWith('Teams/')),
    ['Teams/Weekly/Meeting 1', 'Teams/Monthly/Meeting 2']
  );
  assert.deepEqual(
    template.sourceTitles.filter((title) => title.startsWith('Archive/')),
    ['Archive/Meeting 1', 'Archive/Meeting 2']
  );
  assert.deepEqual(
    tree.groups.flatMap((group) => group.notes.map((note) => note.title)),
    ['Root meeting', 'Other root meeting']
  );
  assert.equal(JSON.stringify(sources), before);
});

test('a single-note top-level group keeps the entire original template together', () => {
  const body = '<h2>Agenda</h2><h2>Actions</h2>';
  const sources = [note('Teams/One', body), note('Teams/Two', body), note('Archive/One', body)];
  const templates = discoverTemplates(sources);
  assert.equal(templates.length, 1);
  assert.equal(templates[0].name, 'Agenda · Actions');
  assert.deepEqual(
    templates[0].sourceTitles,
    sources.map((source) => source.title)
  );
  assert.equal(
    titleGrouping.groupNotePaths(templateNotes(templates[0], sources)).folders.length,
    2
  );
});

test('a loose source note shares the same template as notes in multiple folders', () => {
  const body = '<h2>Agenda</h2><h2>Actions</h2>';
  const sources = ['Teams', 'Archive'].flatMap((folder) =>
    [1, 2].map((index) => note(`${folder}/Meeting ${index}`, body))
  );
  sources.push(note('Loose note', body));
  const templates = discoverTemplates(sources);
  assert.equal(templates.length, 1);
  assert.equal(templates[0].name, 'Agenda · Actions');
  assert.deepEqual(
    templates[0].sourceTitles,
    sources.map((source) => source.title)
  );
});

test('one top-level folder names the template and retains loose sources without splitting', () => {
  const body = '<h2>Agenda</h2><h2>Actions</h2>';
  const sources = [
    note('팀 회의/주간/첫째', body),
    note('팀 회의/월간/둘째', body),
    note('회의', body),
  ];
  const templates = discoverTemplates(sources);
  assert.equal(templates.length, 1);
  assert.equal(templates[0].name, '팀 회의 · Agenda · Actions');
  assert.equal(templates[0].folderName, '팀 회의');
  assert.deepEqual(
    templates[0].sourceTitles,
    sources.map((source) => source.title)
  );
});

test('templates without top-level folders use their common outline and retain source sets', () => {
  const body = '<h2>Agenda</h2><h2>Actions</h2>';
  const sources = [note('One', body), note('Two', body)];
  const [template] = discoverTemplates(sources);
  assert.equal(template.name, 'Agenda · Actions');
  assert.deepEqual(template.sourceTitles, ['One', 'Two']);
  assert.equal(titleGrouping.groupNotePaths(templateNotes(template, sources)).folders.length, 0);
});

test('merged templates retain notebook paths while excluding containers from folder names', () => {
  const body = '<h2>Agenda</h2><h2>Actions</h2>';
  const sources = ['Teams', 'Archive'].flatMap((folder) =>
    [1, 2].map((index) => note(`Notebook/${folder}/Meeting ${index}`, body))
  );
  const templates = discoverTemplates(sources, 'Date', ['Notebook']);
  assert.equal(templates.length, 1);
  assert.equal(templates[0].name, 'Agenda · Actions');
  assert.deepEqual(
    templates[0].sourceTitles,
    sources.map((source) => source.title)
  );
  assert.equal(
    titleGrouping.groupNotePaths(templateNotes(templates[0], sources), ['Notebook']).folders.length,
    2
  );
  const [single] = discoverTemplates(sources.slice(0, 2), 'Date', ['Notebook']);
  assert.equal(single.name, 'Teams · Agenda · Actions');
});

test('shared tables do not produce templates when surrounding document structures differ', () => {
  const table = (value) =>
    '<table><tr><th>Priority</th><th>Case</th><th>Expected</th></tr>' +
    `<tr><td>${value}</td><td>Confidential case</td><td>Secret outcome</td></tr></table>`;
  const sources = [
    note('Tests/One', '<h2>Project plan</h2><h3>Scope</h3>' + table('High') + '<h3>Schedule</h3>'),
    note(
      'Tests/Two',
      '<h2>Release review</h2><h3>Acceptance</h3>' + table('Medium') + '<h3>Risks</h3>'
    ),
  ];
  const before = JSON.stringify(sources);
  assert.deepEqual(discoverTemplates(sources), []);
  assert.equal(JSON.stringify(sources), before);
});

test('recurring title families recover monthly report cores despite different optional sections', () => {
  const sources = [1, 2].map((month) =>
    note(
      `Reports/2026-0${month} VOC Report`,
      '<h2>Summary</h2><p>Confidential result</p><h2>Trend</h2><h2>Risks</h2>' +
        Array.from({ length: 4 }, (_, index) => `<h2>Month ${month} topic ${index}</h2>`).join('')
    )
  );
  const before = JSON.stringify(sources);
  const [template] = discoverTemplates(sources, 'Date', []);
  assert.equal(template.name, 'Reports · Summary · Trend · Risks');
  assert.deepEqual(
    template.sourceTitles,
    sources.map((source) => source.title)
  );
  assert.match(template.markdown, /## Summary[\s\S]*## Trend[\s\S]*## Risks/);
  assert.doesNotMatch(template.markdown, /Confidential|Month|2026-/);
  const newNote = new markdownIt().render(
    fillTemplate(template.markdown, {
      title: 'March report',
      Summary: 'Highlights',
      Trend: 'Stable',
      Risks: 'Follow up',
    })
  );
  assert.match(newNote, /<h1>March report<\/h1>[\s\S]*Follow up/);
  assert.equal(JSON.stringify(sources), before);
});

test('matching titles alone cannot invent templates or pool notes from separate folders', () => {
  const first = note('Team A/2026-01 Report', '<h2>Summary</h2><h2>Trend</h2>');
  const second = note('Team A/2026-02 Report', '<h2>Budget</h2><h2>Revenue</h2>');
  assert.deepEqual(discoverTemplates([first, second]), []);
  const optional = (month) =>
    note(
      `Reports/2026-0${month} Report`,
      '<h2>Summary</h2>' +
        (month < 3 ? '<h2>Trend</h2>' : '') +
        Array.from({ length: 4 }, (_, index) => `<h2>Unique ${month}-${index}</h2>`).join('')
    );
  assert.deepEqual(discoverTemplates([1, 2, 3, 4, 5].map(optional)), []);
  // A repeated title in another folder must not support the title-family fallback.
  const uniqueBody = (id) =>
    '<h2>Core</h2><h2>Related</h2>' +
    Array.from({ length: 4 }, (_, n) => `<h2>Unique ${id}-${n}</h2>`).join('');
  assert.deepEqual(
    discoverTemplates([
      note(first.title, uniqueBody(1)),
      note('Team B/2026-02 Report', uniqueBody(2)),
    ]),
    []
  );
});

test('title family recovery does not duplicate an already discovered whole-note format', () => {
  const sources = [1, 2].map((month) =>
    note(`Reports/2026-0${month} Report`, '<h2>Summary</h2><h2>Trend</h2>')
  );
  assert.equal(discoverTemplates(sources).length, 1);
});

test('different names and folders share a three-section research core despite optional sections', () => {
  const body = (id) =>
    '<h2>Purpose</h2><p>Secret subject</p><h2>Evidence</h2>' +
    '<h2>Next steps</h2>' +
    Array.from({ length: 4 }, (_, index) => `<h2>Unique ${id}-${index}</h2>`).join('');
  const sources = [note('Research/One', body(1)), note('Research/Two', body(2))];
  const [template] = discoverTemplates(sources, 'Date', []);
  assert.equal(template.name, 'Research · Purpose · Evidence · Next steps');
  assert.deepEqual(new Set(template.sourceTitles), new Set(sources.map((source) => source.title)));
  assert.doesNotMatch(template.markdown, /Unique|Secret/);
  assert.match(template.markdown, /## Purpose[\s\S]*## Evidence[\s\S]*## Next steps/);
  const [crossFolder] = discoverTemplates(
    [sources[0], { ...sources[1], title: 'Other/Two' }],
    'Date',
    []
  );
  assert.equal(crossFolder.markdown, template.markdown);
  assert.deepEqual(crossFolder.sourceTitles, ['Research/One', 'Other/Two']);
});

test('numeric-only outer headings cannot support a partial core across different folders', () => {
  const sources = [1, 2].map((id) =>
    note(
      `Folder ${id}/Note ${id}`,
      '<h2>1.</h2><h2>2.</h2><h2>3.</h2>' +
        Array.from({ length: 4 }, (_, index) => `<h2>Unique ${id}-${index}</h2>`).join('')
    )
  );
  assert.deepEqual(discoverTemplates(sources), []);
});

test('folder core recovery cannot merge sources through a weak chain of different three-section cores', () => {
  const sources = [
    ['One', ['Alpha', 'Beta', 'Gamma']],
    ['Two', ['Alpha', 'Beta', 'Gamma', 'Delta']],
    ['Three', ['Beta', 'Gamma', 'Delta']],
  ].map(([title, headings]) =>
    note(
      `Research/${title}`,
      [...headings, ...Array.from({ length: 4 }, (_, index) => `${title} unique ${index}`)]
        .map((heading) => `<h2>${heading}</h2>`)
        .join('')
    )
  );
  const templates = discoverTemplates(sources, 'Date', []);
  assert.equal(templates.length, 2);
  const members = templates.map((template) => [...template.sourceTitles].sort());
  assert.deepEqual(
    new Set(members.map((member) => JSON.stringify(member))),
    new Set([
      JSON.stringify(['Research/One', 'Research/Two']),
      JSON.stringify(['Research/Three', 'Research/Two']),
    ])
  );
});

test('whole-note templates retain tables inside generalized child headings without separate forms', () => {
  const table =
    '<table><tr><th>Environment</th><th>Domain</th></tr>' +
    '<tr><td>prod</td><td>https://private.example</td></tr></table>';
  const sources = [1, 2].map((id) =>
    note(`Server ${id}`, `<h2>Plan</h2><h3>Service ${id}</h3>${table}<h2>Validation</h2>`)
  );
  const templates = discoverTemplates(sources);
  assert.equal(templates.length, 1);
  assert.equal(templates[0].name, 'Plan · Validation');
  assert.match(
    templates[0].markdown,
    /### Service \{\{ Number \}\}[\s\S]*\| Environment \| Domain \|/
  );
  assert.doesNotMatch(templates[0].markdown, /private|Service [12]/);
});

test('discovery retains dates and all source paths as folders gain notes', () => {
  const body = (date) => `<p><strong>${date}</strong></p><h2>Agenda</h2><h2>Actions</h2>`;
  const sources = [
    note('Notebook/Teams/One', body('05/25 월')),
    note('Notebook/Teams/Two', body('06/01 월')),
    note('Notebook/Archive/One', body('06/08 월')),
  ];
  const before = JSON.stringify(sources);
  const templates = discoverTemplates(sources, '날짜', ['Notebook']);
  assert.equal(templates.length, 1);
  assert.equal(templates[0].name, 'Agenda · Actions');
  assert.match(templates[0].markdown, /\*\*\{\{ 날짜 \}\}\*\*/);
  assert.doesNotMatch(templates[0].markdown, /05\/25|06\/01|06\/08/);
  assert.deepEqual(
    templates[0].sourceTitles,
    sources.map((note) => note.title)
  );
  const expanded = [...sources, note('Notebook/Archive/Two', body('06/15 월'))];
  const expandedTemplates = discoverTemplates(expanded, '날짜', ['Notebook']);
  assert.deepEqual(
    expandedTemplates.map((template) => template.name),
    ['Agenda · Actions']
  );
  assert.deepEqual(
    expandedTemplates[0].sourceTitles,
    expanded.map((source) => source.title)
  );
  const [single] = discoverTemplates(sources.slice(0, 2), '날짜', ['Notebook']);
  assert.equal(single.name, 'Teams · Agenda · Actions');
  assert.equal(JSON.stringify(sources), before);
});

test('heading-driven discovery offers a usable common skeleton despite varying fields and tables', () => {
  const sources = [0, 1, 2].map((index) =>
    note(
      `Notebook/Plans/Note ${index}`,
      `<h2>Plan</h2><p>Owner ${index}: private person</p><h2>Steps</h2>` +
        `<table><tr><th>Task ${index}</th><th>Result ${index}</th></tr><tr><td>Private value ${index}</td><td>Confidential result</td></tr></table>` +
        (index === 1 ? '<h2>Appendix</h2><p>Historical detail</p>' : '')
    )
  );
  const before = JSON.stringify(sources);
  const templates = discoverTemplates(sources, 'Date', ['Notebook']);
  assert.equal(templates.length, 1);
  assert.equal(templates[0].name, 'Plans · Plan · Steps');
  assert.deepEqual(
    templates[0].sourceTitles,
    sources.map((note) => note.title)
  );
  assert.match(templates[0].markdown, /## Plan[\s\S]*## Steps/);
  assert.doesNotMatch(
    templates[0].markdown,
    /Owner|Task|Result|Private|Confidential|Historical|Appendix/
  );
  const filled = fillTemplate(templates[0].markdown, {
    title: 'New plan',
    Plan: 'Scope',
    Steps: 'Proceed',
  });
  assert.match(new markdownIt().render(filled), /<h2>Steps<\/h2>[\s\S]*Proceed/);
  assert.equal(JSON.stringify(sources), before);
});

test('topic notes share an outer outline despite many unique child headings and optional sections', () => {
  const renderer = new markdownIt();
  const sources = [
    ['Framework A', ['Concept', 'Version', 'Examples']],
    ['Framework B', ['Concept', 'Examples']],
    ['Language A', ['Concept', 'Version', 'Examples']],
    ['Database', ['Issues', 'Examples']],
    ['Language B', ['Concept', 'Version', 'Examples', 'Questions']],
  ].map(([title, headings], index) => ({
    title,
    description: renderer.render(
      headings
        .map(
          (heading) =>
            `## ${heading}\n\n` +
            Array.from(
              { length: index + 8 },
              (_, detail) =>
                `### ${title} ${heading} topic ${detail}\n\nPrivate explanation ${index}-${detail}\n\n` +
                '```markdown\n## Do not use this code heading\n```'
            ).join('\n\n')
        )
        .join('\n\n')
    ),
  }));
  const before = JSON.stringify(sources);
  const templates = discoverTemplates(sources, 'Date', []);
  assert.equal(templates.length, 1);
  assert.equal(templates[0].name, 'Concept · Version · Examples');
  assert.deepEqual(templates[0].sourceTitles, [
    'Framework A',
    'Framework B',
    'Language A',
    'Language B',
  ]);
  assert.equal(
    templates[0].markdown,
    '## Concept\n\n{{Concept}}\n\n## Version\n\n{{Version}}\n\n## Examples\n\n{{Examples}}'
  );
  assert.doesNotMatch(templates[0].markdown, /Questions|Issues|topic|Private|code heading/);
  const reversed = discoverTemplates([...sources].reverse(), 'Date', [])[0];
  assert.equal(reversed.markdown, templates[0].markdown);
  assert.equal(reversed.name, templates[0].name);
  const filled = fillTemplate(templates[0].markdown, {
    title: 'New topic',
    Concept: 'Overview',
    Version: 'Latest',
    Examples: 'Sample',
  });
  assert.match(renderer.render(filled), /<h2>Concept<\/h2>[\s\S]*<h2>Examples<\/h2>[\s\S]*Sample/);
  assert.doesNotMatch(renderer.render(filled), /<h1>|New topic/);
  assert.equal(JSON.stringify(sources), before);
});

test('repeated tables in one note or unrelated data documents do not produce templates', () => {
  const named =
    '<table><tr><th>Case</th><th>Result</th></tr><tr><td>A</td><td>Secret</td></tr></table>';
  assert.deepEqual(discoverTemplates([note('Only', named + named + named)]), []);
  const unnamed = '<table><tr><td>Value</td><td>Private</td></tr></table>';
  const sources = [
    note('One', '<h2>Unique plan</h2><h2>Schedule</h2>' + unnamed),
    note('Two', '<h2>Other review</h2><h2>Risks</h2>' + unnamed),
  ];
  assert.deepEqual(discoverTemplates(sources), []);
});

test('template names include retained headings at every level, excluding unique sections and deduplicating repeats', () => {
  const sources = [0, 1, 2].map((index) =>
    note(
      `문서 ${index}`,
      (index === 0 ? '<h2>개별 서문</h2>' : '') +
        `<h2>개념</h2><h3>개별 주제 ${index}</h3>` +
        (index < 2 ? '<h2>버전</h2>' : '') +
        '<h2>예제</h2><h3>세부 내용</h3><h4>실행 방법</h4><h2>예제</h2>'
    )
  );
  const [template] = discoverTemplates(sources, '날짜', []);
  assert.equal(template.name, '개념 · 버전 · 예제 · 세부 내용 · 실행 방법');
  assert.doesNotMatch(template.markdown, /개별 서문|개별 주제/);
  assert.match(template.markdown, /### 세부 내용/);
  assert.match(template.markdown, /#### 실행 방법/);
  assert.match(template.markdown, /\{\{예제 \(2\)\}\}/);
});

test('table-only template names separate columns with dots and retain literal slashes', () => {
  const body =
    '<table><tr><th>Input/Output</th><th>Status</th></tr>' +
    '<tr><td>Example</td><td>Ready</td></tr></table>';
  const [template] = discoverTemplates([note('Notes/One', body), note('Notes/Two', body)]);
  assert.equal(template.name, 'Notes · Input/Output · Status');
  assert.match(template.markdown, /Input\/Output/);
  assert.deepEqual(template.sourceTitles, ['Notes/One', 'Notes/Two']);
});

test('long common outlines retain their final child heading in the template name', () => {
  const sections = Array.from({ length: 8 }, (_, index) => `공통 상위 섹션 ${index}의 상세한 제목`);
  const body =
    sections.map((heading) => `<h2>${heading}</h2>`).join('') + '<h3>마지막 하위 헤더</h3>';
  const [template] = discoverTemplates([note('One', body), note('Two', body)], '날짜', []);
  assert.equal(template.name, [...sections, '마지막 하위 헤더'].join(' · '));
  assert.ok(template.name.length > 110);
});

test('merged templates expose all source notes and separate title patterns for each folder', () => {
  const { discoverTitleTemplates } = loadTs('titleTemplates.ts', {
    './template': loadTs('template.ts'),
    './titleGrouping': titleGrouping,
  });
  const body = '<h2>Agenda</h2><h2>Actions</h2>';
  const sources = ['Teams', 'Archive'].flatMap((folder) =>
    [1, 2].map((index) => note(`${folder}/Weekly meeting ${index}`, body))
  );
  const templates = discoverTemplates(sources);
  assert.equal(templates.length, 1);
  const related = templateNotes(templates[0], sources);
  assert.deepEqual(related, sources);
  const titles = discoverTitleTemplates(related);
  assert.deepEqual(
    titles.map((title) => title.pattern),
    ['Archive/Weekly meeting {{ Number }}', 'Teams/Weekly meeting {{ Number }}']
  );
  for (const title of titles) {
    const folder = title.pattern.split('/')[0];
    assert.deepEqual(
      title.sourceTitles,
      sources
        .filter((source) => source.title.startsWith(folder + '/'))
        .map((source) => source.title)
    );
  }
});

test('automatic templates use the entire group and exclude minority sections beyond the first five notes', () => {
  const body = '<h2>Agenda</h2><h2>Actions</h2><h2>Decision</h2>';
  const sources = Array.from({ length: 8 }, (_, index) =>
    note('Folder/Note ' + index, body + (index < 2 ? '<h2>Occasional item</h2><p>secret</p>' : ''))
  );
  const [template] = discoverTemplates(sources);
  assert.equal(template.sourceTitles.length, 8);
  assert.match(template.markdown, /## Decision/);
  assert.doesNotMatch(template.markdown, /Occasional item|secret/);
  assert.deepEqual(template, discoverTemplates(sources)[0]);
});

test('discovery never offers a blank template for single notes or unrelated free-form prose', () => {
  assert.deepEqual(discoverTemplates([note('Only', '<h2>Agenda</h2><h2>Actions</h2>')]), []);
  assert.deepEqual(
    discoverTemplates([
      note('First', '<p>A free-form story.</p>'),
      note('Second', '<p>Another unrelated story.</p>'),
    ]),
    []
  );
});

test('discovery offers all supported structural groups beyond twelve candidates', () => {
  const sources = Array.from({ length: 15 }, (_, index) => [
    note(`Category ${index}/One`, `<h2>Topic ${index}</h2><h2>Action ${index}</h2>`),
    note(`Category ${index}/Two`, `<h2>Topic ${index}</h2><h2>Action ${index}</h2>`),
  ]).flat();
  const templates = discoverTemplates(sources);
  assert.equal(templates.length, 15);
  assert.equal(new Set(templates.flatMap((template) => template.sourceTitles)).size, 30);
});

test('daily scrum discovery preserves dates between escaped HTML tables in their original order', () => {
  const renderer = new markdownIt();
  const table = (person) =>
    '<table><tr><th>이름</th><th>내용</th><th>비고</th></tr>' +
    `<tr><td>Private person ${person}</td><td>Confidential work</td><td>Done</td></tr></table>`;
  const sources = [
    {
      title: 'Daily scrum/Week one',
      description: renderer.render(
        `**05/25 월**\n\n${table('A')}\n\n**05/26 화**\n\n${table('A')}`
      ),
    },
    {
      title: 'Daily scrum/Week two',
      description: renderer.render(
        `**06/01 월**\n\n${table('B')}\n\n**06/02 화**\n\n${table('B')}`
      ),
    },
  ];
  const [template] = discoverTemplates(sources, '날짜');
  assert.deepEqual(
    template.sourceTitles,
    sources.map((source) => source.title)
  );
  assert.match(
    template.markdown,
    /\*\*\{\{ 날짜 \}\}\*\*[\s\S]*\| 이름 \| 내용 \| 비고 \|[\s\S]*\*\*\{\{ 날짜 \(2\) \}\}\*\*[\s\S]*\| 이름 \| 내용 \| 비고 \|/
  );
  assert.doesNotMatch(
    template.markdown,
    /05\/25|05\/26|06\/01|06\/02|Private person|Confidential work|Done/
  );
  const filled = fillTemplate(template.markdown, {
    title: 'Week three',
    날짜: '06/08 월',
    '날짜 (2)': '06/09 화',
  });
  assert.match(
    renderer.render(filled),
    /<strong>06\/08 월<\/strong>[\s\S]*<table>[\s\S]*<strong>06\/09 화<\/strong>[\s\S]*<table>/
  );
});

test('duplicate normalized paths do not count as two notes or prevent discovery in other groups', () => {
  const body = '<h2>Agenda</h2><h2>Actions</h2>';
  assert.deepEqual(
    discoverTemplates([note('한글', body), note('한글'.normalize('NFD'), body)]),
    []
  );
  const [template] = discoverTemplates([
    note('한글', body),
    note('한글'.normalize('NFD'), body),
    note('Other', body),
  ]);
  assert.equal(template.sourceTitles.length, 2);
});

test('template note previews use only the corresponding group and the latest scoped source contents', () => {
  const [template] = discoverTemplates([
    note('Meetings/One', '<h2>Agenda</h2><h2>Actions</h2>'),
    note('Meetings/Two', '<h2>Agenda</h2><h2>Actions</h2>'),
  ]);
  const current = [
    note('Other', '<p>Unrelated body</p>'),
    note('Meetings/Two', '<p>Changed body</p>'),
    note('Meetings/One', '<p>Current body</p>'),
  ];
  const related = templateNotes(template, current);
  assert.deepEqual(
    related.map((item) => item.title),
    ['Meetings/Two', 'Meetings/One']
  );
  assert.match(related[0].description, /Changed body/);
  assert.deepEqual(templateNotes(template, []), []);
  assert.deepEqual(
    templateNotes(template, current.slice(0, 2)).map((item) => item.title),
    ['Meetings/Two']
  );
});

test('source lookup normalizes paths and cannot recover hidden notes absent from the scoped query', () => {
  const template = { name: 'Test', markdown: '# {{title}}', sourceTitles: ['한글', '.Hidden'] };
  const related = templateNotes(template, [
    note('한글'.normalize('NFD'), '<p>Visible</p>'),
    note('한글', '<p>Duplicate</p>'),
    note('Unrelated', '<p>Other</p>'),
  ]);
  assert.equal(related.length, 1);
  assert.match(related[0].description, /Visible/);
});
