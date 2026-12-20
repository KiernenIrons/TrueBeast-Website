import {
  MessageSquare, RefreshCw, QrCode, Radio, Grid3X3, FileText, CalendarDays, ArrowRightLeft, Download,
  type LucideIcon,
} from 'lucide-react';
import type { ToolkitData } from '@/lib/toolkit';

// The tools Kiernen built, as coded. Admin → Tools can rename them, change the
// description/tag/beta badge, hide them and reorder them (src/lib/toolkit.ts);
// the icon, colours and link stay here.

export interface BuiltTool {
  id: string;
  name: string;
  description: string;
  icon: LucideIcon;
  color: string;
  bg: string;
  border: string;
  to: string;
  tag: string;
  beta?: boolean;
  hidden?: boolean;
}

export const BUILT_TOOLS: BuiltTool[] = [
  { id: 'file-converter', name: 'File Converter', description: 'Convert video, audio, images, documents, spreadsheets, ebooks, archives and fonts.', icon: ArrowRightLeft, color: 'text-green-400', bg: 'bg-green-500/10', border: 'border-green-500/20', to: '/tools/file-converter', tag: 'Files' },
  { id: 'youtube-downloader', name: 'YouTube Downloader', description: 'Save YouTube videos as MP4 up to 4K, or just the audio as MP3. No ads.', icon: Download, color: 'text-red-400', bg: 'bg-red-500/10', border: 'border-red-500/20', to: '/tools/youtube-downloader', tag: 'Video' },
  { id: 'meet', name: 'Meet', description: 'Find a time that works for everyone. Share a link, drag over when you are free.', icon: CalendarDays, color: 'text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/20', to: '/meet', tag: 'Scheduling' },
  { id: 'ripple', name: 'Ripple', description: 'Write once, post everywhere - Discord, Telegram, and Bluesky at once.', icon: Radio, color: 'text-violet-400', bg: 'bg-violet-500/10', border: 'border-violet-500/20', to: '/tools/ripple', tag: 'Broadcasting' },
  { id: 'socials-rotator', name: 'Socials Rotator', description: 'Animated OBS overlay that cycles through your social media handles.', icon: RefreshCw, color: 'text-pink-400', bg: 'bg-pink-500/10', border: 'border-pink-500/20', to: '/tools/socials-rotator', tag: 'OBS Overlay' },
  { id: 'qr-generator', name: 'QR Generator', description: 'Create fully customized QR codes with your own colors, shapes, and logo.', icon: QrCode, color: 'text-green-400', bg: 'bg-green-500/10', border: 'border-green-500/20', to: '/tools/qr-generator', tag: 'Design' },
  { id: 'multichat', name: 'MultiChat', description: 'Combine Twitch, Kick, and YouTube chat into one OBS overlay or dock.', icon: MessageSquare, color: 'text-purple-400', bg: 'bg-purple-500/10', border: 'border-purple-500/20', to: '/tools/multichat', tag: 'OBS Overlay', beta: true },
  { id: 'deck', name: 'TrueBeast Deck', description: 'Turn your phone, tablet or any browser into a Stream Deck: OBS, Twitch, mic, music and more. Scan a code and go.', icon: Grid3X3, color: 'text-blue-400', bg: 'bg-blue-500/10', border: 'border-blue-500/20', to: '/deck', tag: 'Streaming' },
  { id: 'resume-builder', name: 'Resume Builder', description: 'Build a polished resume in minutes and export it as a PDF. Free forever.', icon: FileText, color: 'text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500/20', to: '/tools/resume-builder', tag: 'Productivity', beta: true },
];

/** The built tools with the admin's edits applied, in the admin's order (hidden ones included, flagged). */
export function builtWithEdits(data: ToolkitData): BuiltTool[] {
  const order = data.builtOrder ?? [];
  const rank = (id: string) => { const i = order.indexOf(id); return i === -1 ? order.length + BUILT_TOOLS.findIndex((t) => t.id === id) : i; };
  return [...BUILT_TOOLS]
    .sort((a, b) => rank(a.id) - rank(b.id))
    .map((t) => {
      const o = data.built[t.id] ?? {};
      return {
        ...t,
        name: o.name?.trim() || t.name,
        description: o.description?.trim() || t.description,
        tag: o.tag?.trim() || t.tag,
        beta: o.beta ?? t.beta,
        hidden: o.hidden ?? false,
      };
    });
}
