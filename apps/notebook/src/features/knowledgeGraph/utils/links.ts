import { Paragraph, ParagraphUtil } from '../../../components/HeaderSelectBar';
import type { KnowledgeGraphNode } from '../types';

interface NoteLinkTarget {
  title: string;
  paragraph?: string;
  section?: string;
}

/** Resolve the paragraph or card containing a link before falling back to its note. */
export const findKnowledgeGraphLinkSourceNodeId = (
  nodes: KnowledgeGraphNode[],
  pageTitle: string,
  paragraph: Paragraph,
  defaultNodeId?: string
): string | undefined =>
  nodes.find(
    (node) =>
      node.role === 'INSTANCE' &&
      ((ParagraphUtil.isSameParagraph(node.paragraph, paragraph) &&
        (node.paragraph?.origin === pageTitle || node.noteTitle === pageTitle)) ||
        node.paragraphOccurrences?.some(
          (occurrence) =>
            ParagraphUtil.isSameParagraph(occurrence, paragraph) && occurrence.origin === pageTitle
        ))
  )?.id || defaultNodeId;

/** Map the paragraph selected by the viewer's policy to its graph representation. */
export const findKnowledgeGraphLinkTargetNodeId = (
  nodes: KnowledgeGraphNode[],
  titleToNodeMap: Map<string, string>,
  target: NoteLinkTarget,
  paragraphs: readonly Paragraph[]
): string | undefined => {
  if (target.paragraph) {
    const paragraph = ParagraphUtil.findParagraphByKey(paragraphs, target);
    return paragraph
      ? findKnowledgeGraphLinkSourceNodeId(nodes, target.title, paragraph)
      : undefined;
  }
  return titleToNodeMap.get(target.title);
};
