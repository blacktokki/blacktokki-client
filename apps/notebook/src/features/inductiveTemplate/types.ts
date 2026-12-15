export type ExampleNote = { title: string; description?: string; updated?: string };
export type TemplateStage = 'preview' | 'sources' | 'writing';

/** Only structural labels are retained; example body values are never stored here. */
export type TemplateBlock = {
  id: string;
  parentId?: string;
  kind: 'heading' | 'field' | 'table' | 'row' | 'list' | 'date';
  label: string;
  level?: number;
  columns?: string[];
  listType?: 'bullet' | 'number' | 'task';
  dateStyle?: 'plain' | 'bold';
  /** Shared heading text with editable date, number and keyword spans. */
  headingPattern?: string;
  sources: string[];
};

export type TemplateDraft = {
  sourceTitles: string[];
  blocks: TemplateBlock[];
  /** A leading source title, kept separate from shared section IDs. */
  titleHeading?: { level: number; sources: string[] };
};
export type TemplateGroup = { title: string; notes: ExampleNote[] };
export type SavedTemplate = {
  id: string;
  name: string;
  markdown: string;
  sourceTitles: string[];
  updatedAt: string;
};

export type TemplateCandidate = Pick<SavedTemplate, 'name' | 'markdown' | 'sourceTitles'> & {
  /** Locale-independent body used to compute a checksum when creating or resolving links. */
  canonicalMarkdown: string;
  /** Source folder added as a prefix to the catalog name; omitted from note tags. */
  folderName?: string;
};

/** A selected template opens its preview, source list and note-writing workspace. */
export type TemplateNavigationParams = {
  template: string;
  group: string;
  /** Full path of the unsaved note, prefilled when opening its template tag. */
  noteTitle?: string;
};
