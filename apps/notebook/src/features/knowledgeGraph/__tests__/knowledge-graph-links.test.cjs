/* eslint-env node */
const assert = require('node:assert/strict');
const { test } = require('node:test');

const loadTs = require('../../inductiveTemplate/__tests__/loadTs.cjs');
const { ParagraphUtil } = loadTs('../../components/HeaderSelectBar.tsx');
const { findKnowledgeGraphLinkSourceNodeId, findKnowledgeGraphLinkTargetNodeId: resolveTarget } =
  loadTs('../knowledgeGraph/utils/links.ts');
const findKnowledgeGraphLinkTargetNodeId = (nodes, titles, target, paragraphs) =>
  resolveTarget(
    nodes,
    titles,
    target,
    paragraphs ||
      nodes.flatMap((node) =>
        (node.paragraphOccurrences || (node.paragraph ? [node.paragraph] : [])).filter(
          (paragraph) => (paragraph.origin || node.noteTitle) === target.title
        )
      )
  );
const sectionPath = (section, title) =>
  [section, title].map((part) => Buffer.from(part).toString('base64')).join(',');

const paragraph = {
  path: 'parent,paragraph',
  title: '문단',
  level: 2,
  header: '<h2>문단</h2>',
  description: '',
};
const nodes = [
  {
    id: 'note',
    name: '대상 노트',
    noteTitle: '대상 노트',
    role: 'INSTANCE',
    instanceKind: 'NOTE',
  },
  {
    id: 'paragraph',
    name: '문단',
    noteTitle: '대상 노트',
    role: 'INSTANCE',
    instanceKind: 'PARAGRAPH',
    paragraph: { ...paragraph, origin: '대상 노트' },
  },
];

test('uses the paragraph containing a link before the containing note', () => {
  assert.equal(
    findKnowledgeGraphLinkSourceNodeId(nodes, '대상 노트', paragraph, 'note'),
    'paragraph'
  );
});

test('resolves a linked paragraph before its note', () => {
  assert.equal(
    findKnowledgeGraphLinkTargetNodeId(nodes, new Map([['대상 노트', 'note']]), {
      title: '대상 노트',
      paragraph: '문단',
    }),
    'paragraph'
  );
});

test('uses existing note anchor normalization for paragraphs, board paragraphs and cards', () => {
  const title = '2030-04-08 UI 색상 예시 확인 (완료)';
  const fragment = '2030-04-08-ui-색상-예시-확인-완료';
  for (const instanceKind of ['PARAGRAPH', 'CONNECTED_PARAGRAPH', 'BOARD_PARAGRAPH', 'CARD']) {
    const target = {
      ...nodes[1],
      instanceKind,
      name: title,
      paragraph: { ...paragraph, title, path: sectionPath('업무', title), autoSection: '업무' },
    };
    const titleMap = new Map([['대상 노트', 'note']]);
    assert.equal(
      findKnowledgeGraphLinkTargetNodeId([nodes[0], target], titleMap, {
        title: '대상 노트',
        paragraph: fragment,
        section: '업무',
      }),
      'paragraph'
    );
    assert.equal(
      findKnowledgeGraphLinkTargetNodeId([nodes[0], target], titleMap, {
        title: '대상 노트',
        paragraph: fragment,
        section: '다른 업무',
      }),
      undefined
    );
    assert.equal(
      findKnowledgeGraphLinkTargetNodeId([nodes[0], target], titleMap, {
        title: '없는 노트',
        paragraph: fragment,
      }),
      undefined
    );
  }
});

test('graph title matching agrees with the existing note viewer without extra slug rules', () => {
  const cases = [
    ['변경 사항', '변경-사항'],
    ['2030-04-08 UI 확인 (완료)', '2030-04-08-ui-확인-완료'],
    ['UI/색상 예시 — 확인', 'ui/색상-예시-—-확인'],
    ['UI/색상 예시 — 확인', 'ui색상-예시--확인'],
    ['변경 사항', '변경-사항'.normalize('NFD')],
    ['변경 사항', '없는 문단'],
  ];
  for (const [title, fragment] of cases) {
    const content = { ...paragraph, title };
    const key = { paragraph: fragment };
    const matchesViewer = ParagraphUtil.paragraphByKey(content, key);
    for (const instanceKind of ['PARAGRAPH', 'CONNECTED_PARAGRAPH', 'BOARD_PARAGRAPH', 'CARD']) {
      const node = { ...nodes[1], name: title, paragraph: content, instanceKind };
      assert.equal(
        findKnowledgeGraphLinkTargetNodeId([node], new Map(), { title: '대상 노트', ...key }),
        matchesViewer ? node.id : undefined,
        `${instanceKind}: ${title} -> ${fragment}`
      );
    }
  }
});

test('resolves a board paragraph before its board note', () => {
  const boardNodes = [
    { ...nodes[0], id: 'board-note', name: '프로젝트/진행', noteTitle: '프로젝트/진행' },
    {
      ...nodes[1],
      id: 'board-paragraph',
      name: '작업 묶음',
      paragraph: { ...paragraph, title: '작업 묶음' },
      noteTitle: '프로젝트/진행',
      boardTitle: '프로젝트',
      instanceKind: 'BOARD_PARAGRAPH',
    },
  ];
  assert.equal(
    findKnowledgeGraphLinkTargetNodeId(boardNodes, new Map([['프로젝트/진행', 'board-note']]), {
      title: '프로젝트/진행',
      paragraph: '작업 묶음',
    }),
    'board-paragraph'
  );
});

test('finds every source and destination of a shared board paragraph', () => {
  const shared = {
    id: 'board-paragraph',
    name: '작업 묶음',
    role: 'INSTANCE',
    instanceKind: 'BOARD_PARAGRAPH',
    boardTitle: '프로젝트',
    noteTitle: '프로젝트/진행',
    paragraphOccurrences: [
      {
        ...paragraph,
        title: '작업 묶음',
        origin: '프로젝트/진행',
        path: sectionPath('첫 번째', '작업 묶음'),
        autoSection: '첫 번째',
      },
      {
        ...paragraph,
        title: '작업 묶음',
        origin: '프로젝트/완료',
        path: sectionPath('두 번째', '작업 묶음'),
        autoSection: '두 번째',
      },
    ],
  };
  const second = shared.paragraphOccurrences[1];
  assert.equal(findKnowledgeGraphLinkSourceNodeId([shared], '프로젝트/완료', second), shared.id);
  assert.equal(
    findKnowledgeGraphLinkTargetNodeId([shared], new Map(), {
      title: '프로젝트/완료',
      paragraph: '작업 묶음',
      section: '두 번째',
    }),
    shared.id
  );
  assert.equal(
    findKnowledgeGraphLinkTargetNodeId([shared], new Map(), {
      title: '프로젝트/완료',
      paragraph: '작업 묶음',
      section: '첫 번째',
    }),
    undefined
  );
});

test('uses the target section to disambiguate duplicate paragraph titles', () => {
  const duplicateNodes = [
    ...nodes,
    {
      id: 'paragraph:first',
      name: '중복 문단',
      noteTitle: '대상 노트',
      role: 'INSTANCE',
      instanceKind: 'PARAGRAPH',
      paragraph: {
        ...paragraph,
        title: '중복 문단',
        path: sectionPath('첫 번째', '중복 문단'),
        autoSection: '첫 번째',
      },
    },
    {
      id: 'paragraph:second',
      name: '중복 문단',
      noteTitle: '대상 노트',
      role: 'INSTANCE',
      instanceKind: 'PARAGRAPH',
      paragraph: {
        ...paragraph,
        title: '중복 문단',
        path: sectionPath('두 번째', '중복 문단'),
        autoSection: '두 번째',
      },
    },
  ];
  const titleMap = new Map([['대상 노트', 'note']]);

  assert.equal(
    findKnowledgeGraphLinkTargetNodeId(duplicateNodes, titleMap, {
      title: '대상 노트',
      paragraph: '중복 문단',
      section: '두 번째',
    }),
    'paragraph:second'
  );
  assert.equal(
    findKnowledgeGraphLinkTargetNodeId(duplicateNodes, titleMap, {
      title: '대상 노트',
      paragraph: '중복 문단',
      section: '없는 구역',
    }),
    undefined
  );
});
