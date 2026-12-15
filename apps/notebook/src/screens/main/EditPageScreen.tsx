import { useLangContext, useModalsContext, useResizeContext } from '@blacktokki/core';
import { Editor } from '@blacktokki/editor';
import { push } from '@blacktokki/navigation';
import { RouteProp, useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import { StackNavigationProp } from '@react-navigation/stack';
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Alert, StyleProp, ViewStyle } from 'react-native';
import Icon2 from 'react-native-vector-icons/MaterialCommunityIcons';

import { getPageContainerStyle, getPageSectionStyle } from './NoteItemSections';
import { ParagraphUtil } from '../../components/HeaderSelectBar';
import {
  getFilteredPages,
  titleFormat,
  toNoteParams,
  urlToNoteLink,
} from '../../components/SearchBar';
import { useNotePage, useCreateOrUpdatePage, useNotePages } from '../../hooks/useNoteStorage';
import { useNotebookTheme } from '../../hooks/useNotebookTheme';
import AlertModal from '../../modals/AlertModal';
import { previewUrl } from '../../services/notebook';
import { NavigationParamList } from '../../types';

type EditPageScreenRouteProp = RouteProp<NavigationParamList, 'EditPage'>;

const useUnsaveEffect = (
  isPrevent: () => boolean,
  handleUnsaved: () => void,
  currentNoteParams: () => ReturnType<typeof toNoteParams> | undefined
) => {
  const navigation = useNavigation<StackNavigationProp<NavigationParamList>>();
  const route = useRoute<EditPageScreenRouteProp>();
  const { title, paragraph, section } = route.params;
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (!isPrevent()) {
          return;
        }
        e.preventDefault();
        if (e.data.action.type === 'NAVIGATE') {
          const payload = e.data.action.payload as any;
          navigation.push(payload.name, payload.params);
          return;
        }
        handleUnsaved();
      }),
    [navigation]
  );

  useEffect(() => {
    if (
      isPrevent() &&
      JSON.stringify(currentNoteParams()) !==
        JSON.stringify(toNoteParams(title, paragraph, section))
    ) {
      navigation.setParams(currentNoteParams());
      handleUnsaved();
    }
  }, [navigation, title]);

  useEffect(() => {
    const callback = (event: any) => {
      if (isPrevent()) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', callback);
    return () => window.removeEventListener('beforeunload', callback);
  }, []);
};

function noteLinkToUrl(noteLink: ReturnType<typeof toNoteParams>, sourceTitle: string) {
  const source = sourceTitle.split('/').slice(0, -1);
  const target = noteLink.title.split('/');
  while (
    source.length &&
    target.length > 1 &&
    source[0].normalize('NFC') === target[0].normalize('NFC')
  ) {
    source.shift();
    target.shift();
  }
  return (
    [...source.map(() => '..'), ...target].map(encodeURIComponent).join('/') +
    '.md' +
    (noteLink.section ? '?section=' + encodeURIComponent(noteLink.section) : '') +
    (noteLink.paragraph ? '#' + encodeURIComponent(noteLink.paragraph) : '')
  );
}

export const EditPageSection = ({
  title,
  content,
  setContent,
  onCancel,
  onSave,
  contentStyle,
}: {
  title: string;
  content: string;
  setContent: (content: string) => void;
  onCancel?: () => void;
  onSave?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
}) => {
  const { commonStyles, colorScheme } = useNotebookTheme();
  const { lang } = useLangContext();
  const { data: pages = [] } = useNotePages();
  const getChildrenPages = (keyword: string) =>
    pages
      .filter((v) => v.title.startsWith(title + '/'))
      .map((v) => ({
        type: '_CHILDNOTE' as '_CHILDNOTE',
        name: v.title.split(title + '/')[1],
        title: v.title,
      }))
      .filter((v) => v.name.toLowerCase().startsWith(keyword.toLowerCase()));

  return (
    <>
      <View style={[commonStyles.flex, contentStyle]}>
        <Editor
          active
          value={content}
          setValue={setContent}
          theme={colorScheme}
          pasteAutocomplete={(text) => {
            try {
              const noteLink = urlToNoteLink(text, title);
              if (noteLink) {
                return `<a href="${noteLinkToUrl(noteLink, title)}">${
                  noteLink.title + (noteLink.paragraph ? ` > ${noteLink.paragraph}` : '')
                }</a>`;
              }
            } catch {}
          }}
          autoComplete={[
            {
              trigger: '[',
              getMatchedChars: async (pattern) => {
                const childrenPages = getChildrenPages(pattern);
                return [
                  { type: '_NOTELINK', name: pattern, title, paragraph: pattern },
                  ...(childrenPages.length
                    ? childrenPages
                    : [{ type: '_CHILDNOTE', name: pattern, title: title + '/' + pattern }]),
                  ...getFilteredPages(pages, pattern).filter((v) => v.type !== '_LINK'),
                ].map((v) => {
                  const name = v.type === '_NOTELINK' || v.type === '_CHILDNOTE' ? v.name : v.title;
                  const description =
                    v.type === '_NOTELINK'
                      ? `(${titleFormat(v)})`
                      : v.type === '_CHILDNOTE'
                        ? `(${v.title})`
                        : '';
                  const url = noteLinkToUrl(v, title);
                  return {
                    text: name + description,
                    value: `<a href="${url}">${name}</a>`,
                  };
                });
              },
            },
            {
              trigger: 'http',
              getMatchedChars: async (pattern) => {
                const query = 'http' + pattern;
                const url = new URL(query);
                if (url.protocol !== 'http:' && url.protocol !== 'https:') {
                  return [];
                }
                const preview = await previewUrl({ query });
                if (!preview.title) {
                  return [];
                }
                return [
                  {
                    text: preview.title,
                    value: `<a href=${preview.url}>${preview.title}</a>`,
                  },
                  // {
                  //   text:preview.title + '...',
                  //   value:`<a href=${preview.url}>${preview.title}</a><p>${preview.description}...</p>`,
                  // }
                ];
              },
            },
          ]}
        />
      </View>

      {onSave && (
        <View style={commonStyles.buttonContainer}>
          <TouchableOpacity style={[commonStyles.secondaryButton, { flex: 1 }]} onPress={onCancel}>
            <Text style={commonStyles.secondaryButtonText}>{lang('cancel')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[commonStyles.button, { flex: 1, marginLeft: 8 }]}
            onPress={onSave}
          >
            <Text style={commonStyles.buttonText}>{lang('save')}</Text>
          </TouchableOpacity>
        </View>
      )}
    </>
  );
};

export const EditPageScreen: React.FC = () => {
  const route = useRoute<EditPageScreenRouteProp>();
  const isFocused = useIsFocused();
  const { title, paragraph, section, board } = route.params;
  const navigation = useNavigation<StackNavigationProp<NavigationParamList>>();
  const { commonStyles } = useNotebookTheme();
  const isPortrait = useResizeContext() === 'portrait';
  const bodyStyle = getPageSectionStyle(isPortrait, commonStyles.container.paddingHorizontal);
  const { lang } = useLangContext();

  const { data: page, isLoading } = useNotePage(title);
  const [content, setContent] = useState('');

  const mutation = useCreateOrUpdatePage();
  const { setModal } = useModalsContext();
  const checkedRef = useRef<{
    title: string;
    paragraph?: string;
    section?: string;
    initialContent: string;
    unsaved: boolean;
  }>(undefined);

  const handleBack = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('NotePage', toNoteParams(title, paragraph, section));
    }
  };

  const handleSave = async () => {
    if (checkedRef.current === undefined) return;
    const currentTitle = checkedRef.current.title;

    let finalDescription = content;

    // 문단 편집 모드라면 전체 HTML에 병합하는 과정 필요
    if (paragraph && page?.description) {
      const paragraphs = ParagraphUtil.parseHtmlToParagraphs(page.description);
      const targetItem = ParagraphUtil.findParagraphByKey(paragraphs, { paragraph, section });

      if (targetItem) {
        const targetPath = targetItem.path;
        finalDescription = paragraphs
          .map((p) => {
            if (p.path === targetPath) {
              return content;
            }
            if (p.path.startsWith(targetPath + ',')) {
              return '';
            }
            return p.header + p.description;
          })
          .join('');
      }
    }
    await mutation.mutateAsync(
      { title: currentTitle, description: finalDescription },
      {
        onSuccess: () => {
          checkedRef.current = undefined;
          navigation.navigate('NotePage', { ...toNoteParams(title, paragraph, section), board });
        },
        onError: (error: any) => {
          Alert.alert('오류', error.message || '노트를 저장하는 중 오류가 발생했습니다.');
        },
      }
    );
  };

  const handleUnsaved = () => {
    setModal(AlertModal, {
      type: 'UNSAVED',
      callbacks: [
        handleSave,
        () => {
          if (title === checkedRef.current?.title && page?.description !== undefined) {
            setContent(page?.description);
          }
          checkedRef.current = undefined;
          handleBack();
        },
      ],
    });
  };

  if (
    checkedRef.current &&
    title === checkedRef.current.title &&
    paragraph === checkedRef.current.paragraph &&
    section === checkedRef.current.section
  ) {
    checkedRef.current.unsaved = checkedRef.current.initialContent !== content;
  }

  const isPrevent = () => checkedRef.current !== undefined && checkedRef.current.unsaved;

  useEffect(() => {
    if (!isLoading && page?.description !== undefined && !isPrevent()) {
      let initialContent = page.description;

      if (paragraph) {
        const paragraphs = ParagraphUtil.parseHtmlToParagraphs(page.description);
        const targetItem = ParagraphUtil.findParagraphByKey(paragraphs, { paragraph, section });

        if (targetItem) {
          const extractedContent = ParagraphUtil.paragraphDescription(
            paragraphs,
            targetItem.path,
            true
          );

          initialContent = extractedContent;
        }
      }
      initialContent = initialContent.trim();
      setContent(initialContent);
      checkedRef.current = {
        title,
        paragraph,
        section,
        initialContent,
        unsaved: false,
      };
    }
  }, [isLoading, page, title, paragraph, section]);

  useUnsaveEffect(
    isPrevent,
    handleUnsaved,
    () =>
      checkedRef.current &&
      toNoteParams(
        checkedRef.current.title,
        checkedRef.current?.paragraph,
        checkedRef.current?.section
      )
  );
  return (
    isFocused && (
      <View style={[commonStyles.container, getPageContainerStyle(isPortrait)]}>
        <View style={commonStyles.header}>
          {board && (
            <TouchableOpacity
              onPress={isPrevent() ? handleUnsaved : () => push('RecentPages', { title: board })}
              style={[commonStyles.title, { marginRight: 5 }]}
            >
              <Icon2 name="view-dashboard" size={20} color={commonStyles.pressibleText.color} />
            </TouchableOpacity>
          )}
          <Text style={[commonStyles.title, { flex: 1 }]}>
            {titleFormat({ title, paragraph })} - {lang('Edit')}
          </Text>
        </View>
        <EditPageSection
          contentStyle={bodyStyle}
          content={content}
          setContent={setContent}
          title={title}
          onCancel={isPrevent() ? handleUnsaved : handleBack}
          onSave={handleSave}
        />
      </View>
    )
  );
};
