// Icônes au trait fin (1,5 px), dessinées à la main : aucune dépendance externe.

const base = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' };
const I = (paths) => function Icon({ size = 20, ...p }) {
  return <svg {...base} width={size} height={size} aria-hidden="true" {...p}>{paths}</svg>;
};

/**
 * Logo de l'application : cintre blanc sur pastille bleue. Même géométrie que public/icons/icon.svg
 * (trait = 4,7 % du diamètre, terminaisons et angles arrondis, comme les icônes système Android).
 */
export function AppLogo({ size = 28, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" className={className}>
      <circle cx="256" cy="256" r="256" fill="#3566D6" />
      <g transform="translate(256 262) scale(1.1) translate(-256 -262)" fill="none" stroke="#FFFFFF" strokeWidth="24" strokeLinecap="round" strokeLinejoin="round">
        <path d="M226 172a30 30 0 1 1 30 30v20" />
        <path d="M256 222L138 304a20 20 0 0 0 11.4 36.4h213.2a20 20 0 0 0 11.4-36.4L256 222z" />
      </g>
    </svg>
  );
}

export const IconHanger = I(<><path d="M12 7.5a2 2 0 1 1 2-2" /><path d="M12 7.5v1.2L3.5 15.2a1.2 1.2 0 0 0 .7 2.1h15.6a1.2 1.2 0 0 0 .7-2.1L12 8.7" /></>);
export const IconPlus = I(<><path d="M12 5v14M5 12h14" /></>);
export const IconSparkle = I(<><path d="M12 3.5l1.6 4.9 4.9 1.6-4.9 1.6L12 16.5l-1.6-4.9L5.5 10l4.9-1.6z" /><path d="M18.5 16.5l.6 1.9 1.9.6-1.9.6-.6 1.9-.6-1.9-1.9-.6 1.9-.6z" /></>);
export const IconLayers = I(<><path d="M12 4l8 4-8 4-8-4z" /><path d="M4 12l8 4 8-4" /><path d="M4 16l8 4 8-4" /></>);
export const IconCalendar = I(<><rect x="4" y="5.5" width="16" height="14.5" rx="1" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>);
export const IconChart = I(<><path d="M5 19V10M10 19V5M15 19v-7M20 19v-4" /></>);
export const IconUser = I(<><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" /></>);
export const IconFigure = I(<><circle cx="12" cy="4.8" r="1.8" /><path d="M8.5 9.5h7l-1 6h-5z" /><path d="M10 15.5V21M14 15.5V21" /></>);
// Roue crantée classique (8 dents) + moyeu
export const IconSettings = I(<><path d="M18.76 10.20 L21.07 10.44 L21.07 13.56 L18.76 13.80 L18.06 15.51 L19.51 17.31 L17.31 19.51 L15.51 18.06 L13.80 18.76 L13.56 21.07 L10.44 21.07 L10.20 18.76 L8.49 18.06 L6.69 19.51 L4.49 17.31 L5.94 15.51 L5.24 13.80 L2.93 13.56 L2.93 10.44 L5.24 10.20 L5.94 8.49 L4.49 6.69 L6.69 4.49 L8.49 5.94 L10.20 5.24 L10.44 2.93 L13.56 2.93 L13.80 5.24 L15.51 5.94 L17.31 4.49 L19.51 6.69 L18.06 8.49Z" /><circle cx="12" cy="12" r="2.8" /></>);
export const IconCamera = I(<><path d="M4 8.5h3l1.5-2h7l1.5 2h3v10H4z" /><circle cx="12" cy="13.2" r="3.3" /></>);
export const IconLink = I(<><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>);
export const IconWash = I(<><rect x="5" y="3.5" width="14" height="17" rx="1.5" /><path d="M5 7.5h14" /><circle cx="12" cy="14" r="4" /><path d="M9.6 14.6c.8-.6 1.6-.6 2.4 0s1.6.6 2.4 0" /></>);
export const IconImage = I(<><rect x="4" y="5" width="16" height="14" rx="1" /><circle cx="9" cy="10" r="1.5" /><path d="M20 16l-4.5-4.5L7 19" /></>);
export const IconClose = I(<><path d="M6 6l12 12M18 6 6 18" /></>);
export const IconSearch = I(<><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></>);
export const IconFilter = I(<><path d="M4 6h16M7 12h10M10 18h4" /></>);
export const IconArchive = I(<><rect x="4" y="5" width="16" height="4" /><path d="M5.5 9v10h13V9M10 13h4" /></>);
export const IconTrash = I(<><path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13" /></>);
export const IconUp = I(<><path d="M12 19V5M6 11l6-6 6 6" /></>);
export const IconDown = I(<><path d="M12 5v14M6 13l6 6 6-6" /></>);
export const IconDownload = I(<><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></>);
export const IconCopy = I(<><rect x="8" y="8" width="11" height="12" rx="1" /><path d="M5 16V4h11" /></>);
export const IconCheck = I(<><path d="M5 12.5l4.5 4.5L19 7.5" /></>);
export const IconChevronLeft = I(<><path d="M15 5l-7 7 7 7" /></>);
export const IconChevronRight = I(<><path d="M9 5l7 7-7 7" /></>);
export const IconSync = I(<><path d="M19 8a7.5 7.5 0 0 0-13.5 1.5M5 16a7.5 7.5 0 0 0 13.5-1.5" /><path d="M19 4v4h-4M5 20v-4h4" /></>);
export const IconCloudOff = I(<><path d="M3.5 3.5l17 17" /><path d="M8 8.3A4.5 4.5 0 0 0 6.5 17H17m2.6-1.4A3.5 3.5 0 0 0 17 10h-.3a5.5 5.5 0 0 0-6.4-4.3" /></>);
export const IconLocation = I(<><path d="M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.2" /></>);
export const IconRotate = I(<><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M19.5 4.5v4h-4" /></>);
export const IconShare = I(<><path d="M12 15V4M8 8l4-4 4 4" /><path d="M5 12v8h14v-8" /></>);
export const IconHeart = I(<><path d="M12 19.5s-7.5-4.4-7.5-10a4.2 4.2 0 0 1 7.5-2.6 4.2 4.2 0 0 1 7.5 2.6c0 5.6-7.5 10-7.5 10z" /></>);
export const IconExternal = I(<><path d="M14 5h5v5M19 5l-8 8" /><path d="M17 14v5H5V7h5" /></>);
export const IconBrush = I(<><path d="M14.5 4.5l5 5-8.2 8.2a2.5 2.5 0 0 1-1.8.7H7.5" /><path d="M11.5 7.5l5 5" /><path d="M7.5 18.4c-1.6 0-3-1.1-3-2.8 0-1.4 1.2-2.6 2.6-2.6h.4" /></>);
export const IconUndo = I(<><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></>);
export const IconRedo = I(<><path d="M15 14l5-5-5-5" /><path d="M20 9H10a6 6 0 0 0 0 12h3" /></>);
export const IconZoomFit = I(<><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></>);
