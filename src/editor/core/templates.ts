import type { JSONContent } from '@tiptap/core';
import type { DocumentKind } from '../../storage/db';

export interface DocTemplate {
  id: string;
  label: string;
  title: string;
  category?: string;
  docType?: DocumentKind;
  content: JSONContent;
}

export const DEFAULT_WELCOME_DOC: DocTemplate = {
  id: 'welcome',
  label: 'Getting Started',
  title: 'Private Draft — Quick Guide',
  category: 'Starter',
  docType: 'note',
  content: {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 1 },
        content: [{ type: 'text', text: 'Welcome to silo-book' }],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Your personal digital sanctuary — private, offline-first, and built for calm thinking. Everything stays stored directly on your device unless you choose encrypted cloud sync.',
          },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Sanctuary Highlights' }],
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', marks: [{ type: 'bold' }], text: 'Hide Screen (Alt + P): ' },
                  {
                    type: 'text',
                    text: 'Scrambles text from onlookers while keeping the active word at your cursor clear. Hold Alt (or Option) anytime to peek a full sentence.',
                  },
                ],
              },
            ],
          },
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', marks: [{ type: 'bold' }], text: '[[Internal Links]] & Private Universe: ' },
                  {
                    type: 'text',
                    text: 'Type [[ to connect related notes, build backlinks, and explore your personal Knowledge Graph.',
                  },
                ],
              },
            ],
          },
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', marks: [{ type: 'bold' }], text: 'Daily Journal & Time Capsules: ' },
                  {
                    type: 'text',
                    text: 'Capture daily reflections on your calendar or seal a letter to your future self in SILO TIME CAPSULE.',
                  },
                ],
              },
            ],
          },
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', marks: [{ type: 'bold' }], text: 'Local Locks & Safe Backup: ' },
                  {
                    type: 'text',
                    text: 'Protect your library or individual Private Vault notebooks with AES-256-GCM encryption and export portable Safe Backups anytime.',
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
};

const todayLabel = () =>
  new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export const DOC_TEMPLATES: DocTemplate[] = [
  {
    id: 'blank',
    label: 'Blank Document',
    title: 'Untitled Document',
    category: 'General',
    docType: 'note',
    content: {
      type: 'doc',
      content: [{ type: 'paragraph' }],
    },
  },
  {
    id: 'personal-diary',
    label: 'Personal Diary',
    title: `Diary — ${todayLabel()}`,
    category: 'Journal',
    docType: 'journal',
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Personal Diary' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'How today feels' }] },
        { type: 'paragraph' },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Moments worth keeping' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
      ],
    },
  },
  {
    id: 'daily-reflection',
    label: 'Daily Reflection',
    title: `Daily Reflection — ${todayLabel()}`,
    category: 'Journal',
    docType: 'journal',
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Daily Reflection' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'What went well today?' }] },
        { type: 'paragraph' },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'What challenged me?' }] },
        { type: 'paragraph' },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'One gentle intention for tomorrow' }] },
        { type: 'paragraph' },
      ],
    },
  },
  {
    id: 'gratitude-journal',
    label: 'Gratitude Journal',
    title: `Gratitude — ${todayLabel()}`,
    category: 'Journal',
    docType: 'journal',
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Gratitude Journal' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Three small or quiet things I appreciate right now:' }] },
        {
          type: 'orderedList',
          content: [
            { type: 'listItem', content: [{ type: 'paragraph' }] },
            { type: 'listItem', content: [{ type: 'paragraph' }] },
            { type: 'listItem', content: [{ type: 'paragraph' }] },
          ],
        },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Someone I am thankful for' }] },
        { type: 'paragraph' },
      ],
    },
  },
  {
    id: 'letters',
    label: 'Letter to Self / Loved One',
    title: 'Unsent Letter',
    category: 'Personal',
    docType: 'letter',
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Dear Future Me,' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Write from the heart here without rushing...' }] },
        { type: 'paragraph' },
        { type: 'paragraph', content: [{ type: 'text', text: 'With care,' }] },
      ],
    },
  },
  {
    id: 'meeting',
    label: 'Meeting Notes',
    title: 'Meeting Notes',
    category: 'Work & Notes',
    docType: 'note',
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Meeting Notes' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Agenda & Context' }] },
        {
          type: 'bulletList',
          content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Topic 1' }] }] }],
        },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Key Decisions' }] },
        { type: 'paragraph' },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Action Items' }] },
        {
          type: 'taskList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: false },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Follow-up task' }] }],
            },
          ],
        },
      ],
    },
  },
  {
    id: 'brainstorming',
    label: 'Brainstorming',
    title: 'Brainstorming Session',
    category: 'Thinking',
    docType: 'note',
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Brainstorming' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Core Question' }] },
        { type: 'paragraph' },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Unfiltered Ideas' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Promising Threads' }] },
        { type: 'paragraph' },
      ],
    },
  },
  {
    id: 'personal-goals',
    label: 'Personal Goals',
    title: 'Personal Goals & Milestones',
    category: 'Personal',
    docType: 'milestone',
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Personal Goals' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'North Star Intention' }] },
        { type: 'paragraph' },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Milestones' }] },
        {
          type: 'taskList',
          content: [
            { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First meaningful step' }] }] },
            { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Second milestone' }] }] },
          ],
        },
      ],
    },
  },
  {
    id: 'travel-journal',
    label: 'Travel Journal',
    title: 'Travel Journal',
    category: 'Memories',
    docType: 'journal',
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Travel Journal' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Place & atmosphere:' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Sights, Sounds & Flavors' }] },
        { type: 'paragraph' },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Memorable Encounter' }] },
        { type: 'paragraph' },
      ],
    },
  },
  {
    id: 'study-notes',
    label: 'Study Notes',
    title: 'Study Notes',
    category: 'Knowledge',
    docType: 'note',
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Study Notes' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Key Concepts' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Summary in My Own Words' }] },
        { type: 'paragraph' },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Open Questions & Links' }] },
        { type: 'paragraph' },
      ],
    },
  },
  {
    id: 'project-ideas',
    label: 'Project Ideas',
    title: 'Project Concept',
    category: 'Thinking',
    docType: 'note',
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Project Idea' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Why It Matters' }] },
        { type: 'paragraph' },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Scope & First Prototype' }] },
        {
          type: 'taskList',
          content: [
            { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Sketch initial outline' }] }] },
          ],
        },
      ],
    },
  },
];
