import { Text } from '@blacktokki/core';
import { cleanId } from '@blacktokki/editor';
import { TouchableOpacity, View, FlatList, StyleSheet } from 'react-native';
import Icon from 'react-native-vector-icons/FontAwesome';

import { useNotebookTheme } from '../hooks/useNotebookTheme';
import { ParagraphKey } from '../types';

export interface Paragraph {
  path: string;
  autoSection?: string;
  title: string;
  level: number;
  header: string;
  description: string;
}

const base64Encode = (str: string): string => {
  const bytes = new TextEncoder().encode(str);
  const binString = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binString);
};

const base64Decode = (base64: string): string => {
  const binString = atob(base64);
  const bytes = Uint8Array.from(binString, (m) => m.charCodeAt(0));
  return new TextDecoder().decode(bytes);
};

function parseHtmlToParagraphs(html: string): Paragraph[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const result: Paragraph[] = [{ path: '', title: '', header: '', level: 0, description: '' }];

  const headings: string[] = ['H1', 'H2', 'H3', 'H4', 'H5', 'H6'];
  const headerStack: { level: number; title: string }[] = [];
  const titleSet = new Set<string>();
  const titleDuplicate = new Set<string>();

  let current: Paragraph | null = null;
  let cursor = doc.body.firstChild;

  const flushCurrent = () => {
    if (current) {
      result.push(current);
      current = null;
    }
  };

  while (cursor) {
    if (cursor.nodeType === Node.ELEMENT_NODE) {
      const el = cursor as HTMLElement;
      if (headings.includes(el.tagName)) {
        flushCurrent();

        const level = parseInt(el.tagName.substring(1), 10);
        const title = el.textContent?.trim() || '';

        // 헤더 스택 업데이트
        while (headerStack.length > 0 && headerStack[headerStack.length - 1].level >= level) {
          headerStack.pop();
        }
        headerStack.push({ level, title });

        const path = headerStack.map((h) => base64Encode(h.title)).join(',');

        if (!titleSet.has(title)) {
          titleSet.add(title);
        } else if (!titleDuplicate.has(title)) {
          titleDuplicate.add(title);
        }

        current = {
          path,
          title,
          level,
          header: el.outerHTML,
          description: '',
        };
      } else if (current) {
        current.description += el.outerHTML;
      } else {
        // 헤더 밖의 내용 처리
        result[0].description += el.outerHTML;
      }
    } else if (cursor.nodeType === Node.TEXT_NODE && current) {
      current.description += cursor.textContent || '';
    }

    cursor = cursor.nextSibling;
  }

  flushCurrent();
  titleDuplicate.forEach((title) => {
    let parentDuplicate: Set<string | undefined> | undefined;
    let level = 1;
    while ((parentDuplicate === undefined || parentDuplicate.size > 0) && level < 6) {
      const targets = result.filter(
        (v) =>
          v.title === title && (v.autoSection === undefined || parentDuplicate?.has(v.autoSection))
      );
      const parentSet = new Set<string>();
      parentDuplicate = new Set<string>();
      targets.forEach((v) => {
        const pathReverse = v.path.split(',').reverse();
        if (pathReverse.length <= level) {
          return;
        }
        v.autoSection = base64Decode(pathReverse[level]);
        if (!parentSet.has(v.autoSection)) {
          parentSet.add(v.autoSection);
        } else if (!parentDuplicate?.has(v.autoSection)) {
          parentDuplicate?.add(v.autoSection);
        }
      });
      level += 1;
    }
  });
  return result;
}

const paragraphDescription = (paragraphs: Paragraph[], path: string, rootTitle: boolean) => {
  return path
    ? paragraphs
        .filter((v) => v.path === path || v.path.startsWith(path + ','))
        .map((v) => (rootTitle || v.path !== path ? v.header : '') + v.description)
        .join('')
    : '';
};

/** Build a Markdown heading anchor, preserving each space and ASCII hyphens. */
const ghParagraphId = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');

/** Match an existing note link or a GitHub-style anchor within the original ancestor path. */
const paragraphByKey = (paragraph: Paragraph, key: ParagraphKey, allowGithubAnchor = true) => {
  const isTitleMatch =
    paragraph.title === key.paragraph ||
    (key.paragraph !== undefined &&
      (cleanId(paragraph.title) === cleanId(key.paragraph) ||
        (allowGithubAnchor && ghParagraphId(paragraph.title) === key.paragraph)));

  return (
    isTitleMatch &&
    (key.section === undefined || paragraph.path.includes(base64Encode(key.section) + ','))
  );
};

/** Preserve existing link destinations before falling back to GitHub-style anchors. */
const findParagraphByKey = <T extends Paragraph>(
  paragraphs: readonly T[],
  key: Pick<ParagraphKey, 'paragraph' | 'section'>
) => {
  const { paragraph, section } = key;
  if (paragraph === undefined) return undefined;
  return (
    paragraphs.find((item) => paragraphByKey(item, { paragraph, section }, false)) ||
    paragraphs.find((item) => paragraphByKey(item, { paragraph, section }))
  );
};

/** Compare original paragraph identities within the same document. */
const isSameParagraph = (left: Paragraph | undefined, right: Paragraph) =>
  left !== undefined && left.path === right.path && left.autoSection === right.autoSection;

/** Shared paragraph parsing, selection and identity rules for all notebook views. */
export const ParagraphUtil = {
  parseHtmlToParagraphs,
  paragraphDescription,
  paragraphByKey,
  findParagraphByKey,
  isSameParagraph,
  decodeParagraphPath: base64Decode,
};

export default function HeaderSelectBar(props: {
  root: string;
  path: string;
  onPress: (item: Paragraph) => void;
  data: Paragraph[];
}) {
  const { commonStyles } = useNotebookTheme();
  const renderItem = (item: Paragraph) => (
    <TouchableOpacity style={styles.resultItem} onPress={() => props.onPress(item)}>
      {item.level === 0 && <Icon name="file-text-o" size={18} color={commonStyles.text.color} />}
      <Text
        style={[
          props.path === item.path
            ? [commonStyles.title, { marginBottom: 5, marginTop: 3 }]
            : commonStyles.text,
          styles.resultText,
          { left: item.level * 10 + 10 },
        ]}
      >
        {item.level === 0 ? props.root : item.title}
      </Text>
    </TouchableOpacity>
  );
  return (
    <View style={commonStyles.resultsContainer}>
      <FlatList
        data={props.data}
        keyExtractor={(item) => item.path}
        renderItem={({ item }) => renderItem(item)}
        ItemSeparatorComponent={() => <View style={commonStyles.resultSeparator} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  backButton: {
    padding: 8,
  },
  resultItem: {
    padding: 10,
    flexDirection: 'row',
  },
  resultText: {
    fontSize: 14,
  },
});
