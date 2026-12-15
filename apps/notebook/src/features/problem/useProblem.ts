import { useAuthContext } from '@blacktokki/account';
import { cleanHtml, findLists, toRaw } from '@blacktokki/editor';
import { useEffect, useRef, useState } from 'react';

import { ParagraphUtil } from '../../components/HeaderSelectBar';
import { getLinks, titleFormat } from '../../components/SearchBar';
import { useBoardPages } from '../../hooks/useBoardStorage';
import { KeywordContent } from '../../hooks/useKeywordStorage';
import { getSplitTitle, useNotePages } from '../../hooks/useNoteStorage';
import { useUsageMode } from '../../hooks/useUsageMode';
import { Content } from '../../types';

const getReadabilityLevel = (() => {
  function getKoreanRatio(text: string): number {
    return (text.match(/[가-힣]/g) || []).length / text.length;
  }

  function countSyllables(word: string): number {
    word = word.toLowerCase();
    if (word.length <= 3) return 1;
    const vowels = /[aeiouy]+/g;
    const trailingE = /e\b/;
    const matches = word.match(vowels) || [];
    let syllables = matches.length;
    if (trailingE.test(word) && syllables > 1) syllables--;
    return Math.max(syllables, 1);
  }

  function calculateFleschKincaid(text: string): number {
    const sentenceCount = (text.match(/[.!?\n]+/g) || []).length || 1;
    const wordList = text.trim().split(/\s+/);
    const wordCount = wordList.length;
    const syllableCount = wordList.reduce((sum, word) => sum + countSyllables(word), 0);
    return 0.39 * (wordCount / sentenceCount) + 11.8 * (syllableCount / wordCount) - 15.59;
  }

  function classifyFleschKincaid(score: number): number {
    if (score < 3.0) return 1;
    if (score < 6.0) return 2;
    if (score < 9.0) return 3;
    if (score < 12.0) return 4;
    return 5;
  }

  function classifyKoreanReadability(text: string): number {
    const sentences = text.split(/[.?!\n]/).filter((s) => s.trim().length > 0);
    const words = text.trim().split(/\s+/);
    const wordCount = words.length;
    const sentenceCount = sentences.length || 1;
    const avgWordsPerSentence = wordCount / sentenceCount;

    if (avgWordsPerSentence <= 7) return 1; // 매우 쉬움
    if (avgWordsPerSentence <= 10) return 2;
    if (avgWordsPerSentence <= 13) return 3;
    if (avgWordsPerSentence <= 16) return 4;
    return 5; // 매우 어려움
  }

  function _getReadabilityLevel(text: string) {
    const koRatio = getKoreanRatio(text);
    const enGrade = calculateFleschKincaid(text);
    const enLevel = classifyFleschKincaid(enGrade);
    const koLevel = classifyKoreanReadability(text);
    return { koRatio, enLevel, koLevel, level: koLevel * koRatio + enLevel * (1 - koRatio) };
  }
  return _getReadabilityLevel;
})();

const trim = (text: string) => text.replaceAll('\n', '').replaceAll('&nbsp;', '').trim();

export const matchUnlinkedKeyword = (
  text: string,
  keyword: string,
  patterns?: Map<string, RegExp>
) => {
  let pattern = patterns?.get(keyword);
  if (!pattern) {
    const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    pattern = new RegExp(`(?:^|[\\s\\p{P}])${escapedKeyword}(?=$|[\\s\\p{P}])`, 'iu');
    patterns?.set(keyword, pattern);
  }
  return text.match(pattern);
};

export type ProblemItem = [string, string | undefined, string]; // title, path, subtitle
type ProblemSource = {
  id: number;
  title: string;
  updated: string;
  raw: string;
  links: (KeywordContent & { type: '_NOTELINK' })[];
  parentTitle: string | undefined;
};
type ProblemMatrixSource = {
  updated: string;
  isReverseLink: boolean;
  isSubNote: boolean;
  hasBoard: boolean;
};

let problemCacheKey: string | undefined;
let problemCache: Record<
  string,
  {
    record: ProblemItem[];
    source: ProblemSource;
    matrix: Record<string, { record: ProblemItem[]; matrixSource: ProblemMatrixSource }>;
    aggregate?: { reverseLinkCount: number; subNoteCount: number };
  }
> = {};

const getDataLinear = (page: Content) => {
  const existData = problemCache[page.title];
  if (existData?.source.updated === page.updated) {
    return problemCache[page.title];
  }
  const record: ProblemItem[] = [];
  // empty contents
  const paragraphs = ParagraphUtil.parseHtmlToParagraphs(page.description || '');
  const lists = paragraphs
    .map((v) => ({ ...v, lists: findLists(v.description) }))
    .filter((v) => v.lists.length > 0);
  paragraphs
    .filter(
      (v) =>
        v.level !== 0 &&
        trim(ParagraphUtil.paragraphDescription(paragraphs, v.path, false)).length === 0
    )
    .forEach((v) =>
      record.push([page.title, v.level === 0 ? undefined : v.path, 'Empty paragraph'])
    );
  lists
    .filter(
      (v) =>
        v.lists.filter((v2) => v2.items.filter((v2) => trim(v2).length === 0).length > 0).length > 0
    )
    .forEach((v2) => record.push([page.title, v2.level === 0 ? undefined : v2.path, 'Empty list']));

  // duplicate contents
  paragraphs
    .filter(
      (v) =>
        v !== paragraphs.findLast((v2) => v2.title === v.title && v2.autoSection === v.autoSection)
    )
    .forEach((v) =>
      record.push([
        page.title,
        undefined,
        `Duplicate paragraphs(${v.autoSection ? '(' + v.autoSection + ') ' : ''}${v.title})`,
      ])
    );
  paragraphs
    .map((v) => {
      const sentences = cleanHtml(v.description, true, true, true)
        .split('\n')
        .map((v2) => toRaw(v2).trim())
        .filter((v) => v.includes(' ') && v.length > 4);
      return {
        ...v,
        duplicates: sentences.filter((v2, i) => i !== sentences.lastIndexOf(v2)),
      };
    })
    .forEach((v) =>
      v.duplicates.forEach((v2) =>
        record.push([page.title, v.level === 0 ? undefined : v.path, `Duplicate contents(${v2})`])
      )
    );
  // readability
  const readability = page.description
    ? getReadabilityLevel(
        toRaw(
          page.description
            .replaceAll(/<code\b[^>]*>[\s\S]*?<\/code>/gi, '<code></code>')
            .replaceAll(/<br\s*[/]?>/gi, '\r\n')
        )
      )
    : { level: 0 };
  if (readability.level > 3.0) {
    record.push([
      page.title,
      undefined,
      `Too high readability score: ${readability.level.toFixed(4)} > 3.0`,
    ]);
  }
  const links = getLinks([page], true).filter((v) => v.type === '_NOTELINK');
  links
    .filter(
      (link) =>
        link.title === page.title &&
        link.paragraph !== undefined &&
        !ParagraphUtil.findParagraphByKey(paragraphs, link)
    )
    .forEach((link) =>
      record.push([page.title, undefined, `Unknown paragraph link(${titleFormat(link)})`])
    );
  const splitTitle = getSplitTitle(page.title);
  const parentTitle = page.description && splitTitle.length === 2 ? splitTitle[0] : undefined;
  const raw = toRaw(cleanHtml(page.description || '', true, true, false));
  problemCache[page.title] = {
    record,
    source: { id: page.id, title: page.title, updated: page.updated, links, parentTitle, raw },
    matrix: {},
  };
  return problemCache[page.title];
};

const getDataMatrix = (
  source: ProblemSource,
  target: { title: string; updated: string; description?: string },
  hasBoard = false
) => {
  if (source.title === target.title) {
    return [];
  }
  const existData = problemCache[source.title];
  const existTarget = existData.matrix[target.title];
  if (
    existData?.source.updated === source.updated &&
    existTarget?.matrixSource.updated === target.updated &&
    existTarget?.matrixSource.hasBoard === hasBoard
  ) {
    return existTarget.record;
  }
  const record: ProblemItem[] = [];
  const links = source.links.filter((link) => link.title === target.title);
  let isSubNote = false;
  let isReverseLink = false;

  if (target.description) {
    const description = target.description;
    const _target = problemCache[target.title].source;
    //unknown paragraph
    links
      .filter(
        (link) =>
          link.paragraph !== undefined &&
          ParagraphUtil.findParagraphByKey(
            ParagraphUtil.parseHtmlToParagraphs(description),
            link
          ) === undefined
      )
      .forEach((link) => {
        record.push([link.origin, undefined, `Unknown paragraph link(${titleFormat(link)})`]);
      });
    //unlinked keyword
    const sourceName = source.title;
    if (
      _target.parentTitle !== source.title &&
      _target.links.find((v) => v.name.toLowerCase() === sourceName.toLowerCase()) === undefined
    ) {
      if (_target.raw.toLowerCase().includes(sourceName.toLowerCase())) {
        const match = matchUnlinkedKeyword(_target.raw, sourceName);
        if (match) {
          record.push([target.title, undefined, `Unlinked note keyword: ${match[0]}`]);
        }
      }
    }
    source.links
      .filter(
        (link) =>
          _target.parentTitle !== link.title &&
          link.title.toLowerCase() !== link.name.toLowerCase() && // alias link only
          link.title !== target.title && // not self link
          _target.links.find(
            (v) =>
              v.name.toLowerCase() === link.name.toLowerCase() &&
              v.title === link.title &&
              v.paragraph === link.paragraph &&
              (link.section === undefined || v.section === link.section)
          ) === undefined
      )
      .forEach((link) => {
        if (_target.raw.toLowerCase().includes(link.name.toLowerCase())) {
          const match = matchUnlinkedKeyword(_target.raw, link.name);
          if (match) {
            record.push([
              target.title,
              undefined,
              `Unlinked note keyword: ${match[0]} => ${titleFormat(link)}(${link.origin})`,
            ]);
          }
        }
      });
    isSubNote = target.title.startsWith(source.title + '/');
    isReverseLink = _target?.links.some((l) => l.title === source.title) || false;
  } else {
    //unknown note
    links.forEach((link) => {
      record.push([link.origin, undefined, `Unknown note link(${titleFormat(link)})`]);
    });

    //empty parent note
    if (source.parentTitle === target.title && !hasBoard) {
      record.push([source.parentTitle, undefined, `Empty parent note(${source.parentTitle})`]);
    }
  }

  existData.matrix[target.title] = {
    record,
    matrixSource: {
      updated: target.updated,
      isReverseLink,
      isSubNote,
      hasBoard,
    },
  };
  existData.aggregate = undefined;
  return record;
};

const getDataAggregate = (source: ProblemSource, boardCount: number): ProblemItem[] => {
  const aggregateRecords: ProblemItem[] = [];
  const aggregate = problemCache[source.title].aggregate || {
    reverseLinkCount: 0,
    subNoteCount: 0,
  };
  const parentNoteCount = source.parentTitle ? 1 : 0;
  if (!problemCache[source.title].aggregate) {
    const matrixEntries = Object.values(problemCache[source.title].matrix);
    matrixEntries.forEach(({ matrixSource }) => {
      if (matrixSource.isReverseLink) aggregate.reverseLinkCount++;
      if (matrixSource.isSubNote) aggregate.subNoteCount++;
    });
    problemCache[source.title].aggregate = aggregate;
  }

  // (연관 보드 수 + 역 노트링크 수 + 상위 노트) == 0
  if (source.raw.length > 0 && boardCount + aggregate.reverseLinkCount + parentNoteCount === 0) {
    aggregateRecords.push([
      source.title,
      undefined,
      'Isolated note', // +
      // `\n(boards: ${boardCount}, reverse links: ${reverseLinkCount}, parent note: ${parentNoteCount})`,
    ]);
  }

  return aggregateRecords;
};

export const getData = (
  userId: number,
  notebookId: number,
  pages: Content[],
  boards: Content[]
) => {
  const records: {
    title: string;
    path: string | undefined;
    paragraph: string | undefined;
    subtitles: string[];
  }[] = [];
  const cacheKey = `${userId}:${notebookId}`;
  if (cacheKey !== problemCacheKey) {
    problemCache = {};
    problemCacheKey = cacheKey;
  }
  const titleSet = new Set([...pages, ...boards].map((v) => v.title));
  pages
    .map(getDataLinear)
    .flatMap(({ record, source }) => {
      const unknownPages = source.links
        .filter((v) => !titleSet.has(v.title))
        .map((v) => ({ title: v.title, updated: '' }));
      if (source.parentTitle && !titleSet.has(source.parentTitle)) {
        unknownPages.push({ title: source.parentTitle, updated: '' });
      }
      const boardCount = boards.filter((b) => b.title === source.parentTitle).length;
      return [
        ...[...pages, ...unknownPages].flatMap((target) =>
          getDataMatrix(
            source,
            target,
            boards.some((b) => b.title === target.title || b.title === source.parentTitle)
          )
        ),
        ...getDataAggregate(source, boardCount),
        ...record,
      ];
    })
    .forEach(([title, path, subtitle]) => {
      const i = records.findIndex((v) => v.title === title && v.path === path);
      if (i >= 0) {
        records[i].subtitles.push(subtitle);
      } else {
        const paragraph = path
          ?.split(',')
          .map((v) => ParagraphUtil.decodeParagraphPath(v))
          .reverse()[0];
        records.push({ title, path, paragraph, subtitles: [subtitle] });
      }
    });
  return records;
};

/** Graph validation needs reference integrity and isolation, without the all-note keyword matrix. */
export const getValidationData = (pages: Content[], boards: Content[]) => {
  const pageByTitle = new Map(pages.map((page) => [page.title, page]));
  const boardTitles = new Set(boards.map((board) => board.title));
  const linksByTitle = new Map(
    pages.map((page) => [
      page.title,
      getLinks([page], true).filter((link) => link.type === '_NOTELINK'),
    ])
  );
  const referencedTitles = new Set<string>();
  for (const page of pages) {
    if (page.description) {
      for (const link of linksByTitle.get(page.title) ?? []) {
        if (link.title !== page.title) referencedTitles.add(link.title);
      }
    }
  }
  const paragraphCache = new Map<string, ReturnType<typeof ParagraphUtil.parseHtmlToParagraphs>>();
  const records: { title: string; paragraph?: string; subtitles: string[] }[] = [];
  const recordsByTitle = new Map<string, (typeof records)[number]>();
  const addSubtitles = (title: string, subtitles: string[]) => {
    if (subtitles.length === 0) return;
    let record = recordsByTitle.get(title);
    if (!record) {
      record = { title, subtitles: [] };
      recordsByTitle.set(title, record);
      records.push(record);
    }
    record.subtitles.push(...subtitles);
  };
  for (const page of pages) {
    const subtitles: string[] = [];
    const links = linksByTitle.get(page.title) ?? [];
    const splitTitle = getSplitTitle(page.title);
    const parentTitle = page.description && splitTitle.length === 2 ? splitTitle[0] : undefined;
    const missingTargetCounts = new Map<string, number>();
    for (const link of links) {
      if (!pageByTitle.has(link.title) && !boardTitles.has(link.title)) {
        missingTargetCounts.set(link.title, (missingTargetCounts.get(link.title) ?? 0) + 1);
      }
    }
    if (parentTitle && !pageByTitle.has(parentTitle) && !boardTitles.has(parentTitle)) {
      missingTargetCounts.set(parentTitle, (missingTargetCounts.get(parentTitle) ?? 0) + 1);
    }
    for (const link of links) {
      if (link.title === page.title && link.paragraph === undefined) continue;
      const target = pageByTitle.get(link.title);
      if (!target && boardTitles.has(link.title)) continue;
      if (!target?.description) {
        for (
          let occurrence = 0;
          occurrence < (missingTargetCounts.get(link.title) ?? 1);
          occurrence++
        ) {
          subtitles.push(`Unknown note link(${titleFormat(link)})`);
        }
      } else if (link.paragraph !== undefined) {
        let paragraphs = paragraphCache.get(target.title);
        if (!paragraphs) {
          paragraphs = ParagraphUtil.parseHtmlToParagraphs(target.description);
          paragraphCache.set(target.title, paragraphs);
        }
        if (!ParagraphUtil.findParagraphByKey(paragraphs, link)) {
          subtitles.push(`Unknown paragraph link(${titleFormat(link)})`);
        }
      }
    }
    if (
      parentTitle &&
      !boardTitles.has(parentTitle) &&
      !pageByTitle.get(parentTitle)?.description
    ) {
      const parentSubtitles: string[] = [];
      for (
        let occurrence = 0;
        occurrence < (missingTargetCounts.get(parentTitle) ?? 1);
        occurrence++
      ) {
        parentSubtitles.push(`Empty parent note(${parentTitle})`);
      }
      addSubtitles(parentTitle, parentSubtitles);
    }
    if (
      !parentTitle &&
      !referencedTitles.has(page.title) &&
      toRaw(cleanHtml(page.description || '', true, true, false)).length > 0
    ) {
      subtitles.push('Isolated note');
    }
    addSubtitles(page.title, subtitles);
  }
  return records;
};

export default (delay?: number, options?: { validationOnly?: boolean }) => {
  const { auth } = useAuthContext();
  const { data: pages = [], isLoading } = useNotePages();
  const { data: boards = [], isLoading: isBoardLoading } = useBoardPages();
  const { notebook } = useUsageMode();
  const validationOnly = options?.validationOnly === true;
  const [data, setData] = useState<{ title: string; paragraph?: string; subtitles: string[] }[]>();
  const timeoutRef = useRef<NodeJS.Timeout>(undefined);
  useEffect(() => {
    if (isLoading || isBoardLoading) return;
    timeoutRef.current && clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => {
      setData(
        validationOnly
          ? getValidationData(pages, boards)
          : getData(auth.user?.id || 0, notebook?.id || 0, pages, boards)
      );
      timeoutRef.current = undefined;
    }, delay || 250);
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [pages, boards, auth.user, notebook, isLoading, isBoardLoading, validationOnly]);
  return { data: data || [], isLoading: isLoading || isBoardLoading || data === undefined };
};
