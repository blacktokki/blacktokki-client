/* eslint-env node */
const domino = require('@mixmark-io/domino');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const loadTs = require('../../inductiveTemplate/__tests__/loadTs.cjs');
const { ParagraphUtil } = loadTs('../../components/HeaderSelectBar.tsx');
const editor = loadTs('../../../../../packages/blacktokki-editor/src/lib/dom.ts');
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
const { getData, getValidationData } = loadTs('../problem/useProblem.ts', {
  '@blacktokki/account': {},
  '@blacktokki/editor': editor,
  '../../components/HeaderSelectBar': { ParagraphUtil },
  '../../components/SearchBar': search,
  '../../hooks/useBoardStorage': {},
  '../../hooks/useNoteStorage': {
    getSplitTitle: (title) => [title.slice(0, title.lastIndexOf('/')), title.split('/').at(-1)],
  },
  '../../hooks/useUsageMode': {},
});
const { findKnowledgeGraphLinkTargetNodeId } = loadTs('../knowledgeGraph/utils/links.ts');
const { evaluateKnowledgeGraphAxioms } = loadTs('../knowledgeGraph/utils/axioms.ts');

test('viewer, graph references and both validators select the same original paragraph', async (t) => {
  const previous = { DOMParser: global.DOMParser, Node: global.Node, location: global.location };
  global.location = { origin: 'https://notebook.test', href: 'https://notebook.test/Home' };
  global.Node = domino.createWindow('').Node;
  global.DOMParser = class {
    parseFromString(html) {
      const document = domino.createWindow(html, global.location.href).document;
      const querySelectorAll = document.querySelectorAll.bind(document);
      Object.defineProperty(document, 'querySelectorAll', {
        value: (selector) => Array.from(querySelectorAll(selector)),
      });
      return document;
    }
  };
  const title = '2030-04-08 v2 예시 색상 및 글꼴 확인';
  const punctuationTitle = '2030-05-12 계산 기준 보완 — 변경 기록';
  const html =
    `<h1>작업</h1><h2>${title}</h2><p>본문</p>` +
    '<h2>첫째</h2><h3>중복 문단</h3><p>첫 번째</p>' +
    '<h2>둘째</h2><h3>중복 문단</h3><p>두 번째</p>' +
    '<h2>Alpha Beta</h2><p>먼저</p><h2>alpha-beta</h2><p>나중</p>' +
    `<h2>${punctuationTitle}</h2><p>계산 예시.</p>` +
    '<h2>Review: A/B (v1.2)!</h2><p>검토 예시.</p>' +
    '<h2>문단 <em>강조</em>와 <code>코드_예시</code> &amp; 기호</h2><p>서식 예시.</p>' +
    '<h2>두  칸\t공백</h2><p>공백 예시.</p>' +
    '<h2>API_Name - 변경!</h2><p>식별자 예시.</p>' +
    '<h2>A.B</h2><p>문장부호 있음.</p><h2>AB</h2><p>기존 목적지.</p>';
  const sourceTitle = 'journal/source/entry__ITEM-101';
  const targetTitle = 'journal/target/entry__ITEM-101';
  const cases = [
    { name: 'dated heading slug', fragment: '2030-04-08-v2-예시-색상-및-글꼴-확인', title },
    { name: 'original heading text', fragment: title, title },
    { name: 'ancestor without autoSection', fragment: title, section: '작업', title },
    {
      name: 'GitHub anchor removes an em dash and preserves both surrounding spaces',
      fragment: '2030-05-12-계산-기준-보완--변경-기록',
      title: punctuationTitle,
    },
    {
      name: 'legacy anchor still preserves the em dash',
      fragment: '2030-05-12-계산-기준-보완-—-변경-기록',
      title: punctuationTitle,
    },
    {
      name: 'original punctuation heading still resolves',
      fragment: punctuationTitle,
      title: punctuationTitle,
    },
    {
      name: 'GitHub anchor removes ASCII punctuation',
      fragment: 'review-ab-v12',
      title: 'Review: A/B (v1.2)!',
    },
    {
      name: 'GitHub anchor uses visible text and preserves underscores',
      fragment: '문단-강조와-코드_예시--기호',
      title: '문단 강조와 코드_예시 & 기호',
    },
    {
      name: 'GitHub anchor preserves each space and removes other whitespace',
      fragment: '두--칸공백',
      title: '두  칸\t공백',
    },
    {
      name: 'GitHub anchor preserves ASCII hyphens',
      fragment: 'api_name---변경',
      title: 'API_Name - 변경!',
    },
    {
      name: 'existing destination takes precedence over a new GitHub anchor collision',
      fragment: 'ab',
      title: 'AB',
    },
    {
      name: 'GitHub anchor respects the requested ancestor',
      fragment: '2030-05-12-계산-기준-보완--변경-기록',
      section: '작업',
      title: punctuationTitle,
    },
    {
      name: 'GitHub anchor does not bypass a missing ancestor',
      fragment: '2030-05-12-계산-기준-보완--변경-기록',
      section: '없음',
    },
    {
      name: 'same-note GitHub anchor resolves',
      fragment: '2030-05-12-계산-기준-보완--변경-기록',
      title: punctuationTitle,
      self: true,
    },
    { name: 'missing GitHub anchor remains unknown', fragment: 'review-ab-v13' },
    { name: 'incoming fragments are not stripped of punctuation', fragment: 'review-ab-v1.2' },
    {
      name: 'duplicate without section',
      fragment: '중복-문단',
      title: '중복 문단',
      ancestor: '첫째',
    },
    {
      name: 'duplicate with section',
      fragment: '중복-문단',
      section: '둘째',
      title: '중복 문단',
      ancestor: '둘째',
    },
    {
      name: 'higher ancestor with duplicates',
      fragment: '중복-문단',
      section: '작업',
      title: '중복 문단',
      ancestor: '첫째',
    },
    {
      name: 'normalization collision follows document order',
      fragment: 'alpha-beta',
      title: 'Alpha Beta',
    },
    { name: 'missing heading', fragment: '없는 문단' },
    { name: 'missing section', fragment: '중복-문단', section: '없음' },
    { name: 'heading itself is not an ancestor', fragment: title, section: title },
    {
      name: 'same-note existing heading',
      fragment: '중복-문단',
      section: '둘째',
      title: '중복 문단',
      ancestor: '둘째',
      self: true,
    },
    { name: 'same-note missing heading', fragment: '없는 문단', self: true },
  ];
  try {
    for (const [index, entry] of cases.entries()) {
      await t.test(entry.name, () => {
        const href =
          (entry.self ? '' : '../target/entry__ITEM-101.md') +
          (entry.section ? '?section=' + encodeURIComponent(entry.section) : '') +
          '#' +
          encodeURIComponent(entry.fragment);
        // Same-note links with a section use the existing explicit note URL.
        const url =
          entry.self && entry.section
            ? '/NotePage?title=' +
              encodeURIComponent(sourceTitle) +
              '&section=' +
              encodeURIComponent(entry.section) +
              '#' +
              encodeURIComponent(entry.fragment)
            : href;
        const source = {
          id: 1,
          title: sourceTitle,
          updated: String(index),
          description: `<p>문단 참조: <a href="${url}">참조</a></p>` + (entry.self ? html : ''),
        };
        const target = entry.self
          ? source
          : { id: 2, title: targetTitle, updated: 'target', description: html };
        const pages = entry.self ? [source] : [source, target];
        const [link] = search.getLinks([source], true);
        assert.equal(link.title, target.title);
        const paragraphs = ParagraphUtil.parseHtmlToParagraphs(target.description);
        const selected = ParagraphUtil.findParagraphByKey(paragraphs, link);
        assert.equal(selected?.title, entry.title);
        if (selected) assert.equal(ParagraphUtil.paragraphByKey(selected, link), true);
        if (entry.ancestor) assert.equal(selected.autoSection, entry.ancestor);

        const nodes = paragraphs
          .filter((p) => p.level > 0)
          .map((paragraph, i) => ({
            id: 'paragraph:' + i,
            name: 'Graph display ' + i,
            noteTitle: target.title,
            role: 'INSTANCE',
            instanceKind: i % 2 ? 'CARD' : 'PARAGRAPH',
            paragraph: { ...paragraph, origin: target.title },
          }));
        const sourceNode = {
          id: 'source',
          name: source.title,
          noteTitle: source.title,
          role: 'INSTANCE',
          instanceKind: 'NOTE',
        };
        const graphNodes = [sourceNode, ...nodes.toReversed()];
        const targetId = findKnowledgeGraphLinkTargetNodeId(
          graphNodes,
          new Map(),
          link,
          paragraphs
        );
        assert.equal(
          targetId,
          selected ? nodes.find((node) => node.paragraph.path === selected.path).id : undefined
        );

        const suggestions = getData(1, index + 100, pages, []);
        const validation = getValidationData(pages, []);
        const unknownParagraphs = (records) =>
          records.flatMap((record) =>
            record.title === source.title
              ? record.subtitles.filter((subtitle) => subtitle.startsWith('Unknown paragraph link'))
              : []
          );
        assert.equal(unknownParagraphs(suggestions).length, entry.title ? 0 : 1);
        assert.deepEqual(unknownParagraphs(validation), unknownParagraphs(suggestions));
        const edges = targetId
          ? [{ id: 'reference', source: sourceNode.id, target: targetId, type: 'REFERENCES' }]
          : [];
        const result = evaluateKnowledgeGraphAxioms(graphNodes, edges, validation);
        assert.equal(
          result.violations.filter((v) => v.message.includes('Unknown paragraph link')).length,
          entry.title ? 0 : 1
        );
      });
    }
  } finally {
    Object.assign(global, previous);
  }
});

test('a shared board paragraph resolves by its original occurrence rather than its displayed title', () => {
  const original = {
    title: '원본 문단',
    path: 'parent,child',
    level: 2,
    header: '',
    description: '',
    origin: 'Board/Second',
  };
  const node = {
    id: 'shared',
    role: 'INSTANCE',
    instanceKind: 'BOARD_PARAGRAPH',
    name: '표시 이름',
    noteTitle: 'Board/First',
    boardTitle: 'Board',
    paragraph: { ...original, origin: 'Board/First' },
    paragraphOccurrences: [{ ...original, origin: 'Board/First' }, original],
  };
  assert.equal(
    findKnowledgeGraphLinkTargetNodeId(
      [node],
      new Map(),
      { title: 'Board/Second', paragraph: '원본-문단' },
      [original]
    ),
    'shared'
  );
  assert.equal(
    findKnowledgeGraphLinkTargetNodeId(
      [node],
      new Map(),
      { title: 'Other', paragraph: '원본-문단' },
      [original]
    ),
    undefined
  );
});
