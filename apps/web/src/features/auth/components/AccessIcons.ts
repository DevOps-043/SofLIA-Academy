import { createLucideIcon } from 'lucide-react'

// A translucent fill keeps the pictograms legible over both glass themes.
export const IdentityIcon = createLucideIcon('IdentityIcon', [
  [
    'rect',
    {
      key: 'frame',
      x: '2',
      y: '4',
      width: '20',
      height: '16',
      rx: '5',
      fill: 'currentColor',
      fillOpacity: '.08',
    },
  ],
  [
    'circle',
    {
      key: 'face',
      cx: '9',
      cy: '10',
      r: '2.2',
      fill: 'currentColor',
      fillOpacity: '.26',
    },
  ],
  [
    'path',
    { key: 'line', d: 'M5.8 16c.8-2.9 5.6-2.9 6.4 0M15 10h3.5M15 14h2' },
  ],
])
export const AccessKey = createLucideIcon('AccessKey', [
  [
    'path',
    {
      key: 'key',
      d: 'M9.5 11.5a6.5 6.5 0 1 1 4 4L11 18H8v3H3v-3.5z',
      fill: 'currentColor',
      fillOpacity: '.12',
      transform: 'translate(0 -1)',
    },
  ],
  [
    'circle',
    { key: 'hole', cx: '16.4', cy: '9.1', r: '1.2', fill: 'currentColor' },
  ],
])
export const ProfileIcon = createLucideIcon('ProfileIcon', [
  [
    'circle',
    {
      key: 'ring',
      cx: '12',
      cy: '12',
      r: '9.5',
      fill: 'currentColor',
      fillOpacity: '.08',
    },
  ],
  [
    'circle',
    {
      key: 'user',
      cx: '12',
      cy: '9.5',
      r: '3',
      fill: 'currentColor',
      fillOpacity: '.2',
    },
  ],
  ['path', { key: 'shoulders', d: 'M5.7 19c1.1-5.5 11.5-5.5 12.6 0' }],
])
export const LetterIcon = createLucideIcon('LetterIcon', [
  [
    'rect',
    {
      key: 'sheet',
      x: '2',
      y: '4',
      width: '20',
      height: '16',
      rx: '5',
      fill: 'currentColor',
      fillOpacity: '.1',
    },
  ],
  [
    'path',
    {
      key: 'flap',
      d: 'm5.5 8.5 5 3.8a2.5 2.5 0 0 0 3 0l5-3.8',
      fill: 'currentColor',
      fillOpacity: '.18',
    },
  ],
])
