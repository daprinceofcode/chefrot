import React, { useState } from 'react';
import { COVER_ART_MAP } from '../utils/sampleRecipes';

export const WavyDivider: React.FC<{ className?: string; color?: string }> = ({
  className = '',
  color = 'rgba(36, 30, 26, 0.16)',
}) => (
  <svg
    viewBox="0 0 360 12"
    fill="none"
    preserveAspectRatio="none"
    aria-hidden="true"
    className={`w-full h-3 ${className}`}
  >
    <path
      d="M2 6C18 1.5 34 10.5 50 6C66 1.5 82 10.5 98 6C114 1.5 130 10.5 146 6C162 1.5 178 10.5 194 6C210 1.5 226 10.5 242 6C258 1.5 274 10.5 290 6C306 1.5 322 10.5 338 6C346 3.5 352 5 358 6"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

export const SquiggleUnderline: React.FC<{ color?: string; className?: string }> = ({
  color = '#C84B31',
  className = '',
}) => (
  <svg
    viewBox="0 0 180 12"
    fill="none"
    preserveAspectRatio="none"
    aria-hidden="true"
    className={`w-full h-2.5 ${className}`}
  >
    <path
      d="M2 7.5C28 2 52 11 78 6C104 1 130 10.5 178 5"
      stroke={color}
      strokeWidth="3"
      strokeLinecap="round"
    />
  </svg>
);

export const DOODLE_COVERS = [
  { key: 'chicken', label: 'Chicken', bg: '#F7EFE2' },
  { key: 'beef', label: 'Beef', bg: '#F7EFE2' },
  { key: 'pork', label: 'Pork', bg: '#F7EFE2' },
  { key: 'seafood', label: 'Seafood', bg: '#EEF3F6' },
  { key: 'tofu', label: 'Tofu', bg: '#F0F3EA' },
  { key: 'dessert', label: 'Dessert', bg: '#FBF0EC' },
  { key: 'salad', label: 'Salad', bg: '#EEF3E8' },
  { key: 'soup', label: 'Soup', bg: '#F9EFE2' },
  { key: 'other', label: 'Other', bg: '#FBF5E9' },
] as const;

const DoodleArtwork: React.FC<{ variant: string }> = ({ variant }) => {
  switch (variant) {
    case 'doodle-tomato':
      return (
        <svg viewBox="0 0 220 150" className="w-full h-full" aria-hidden="true">
          <rect width="220" height="150" fill="#FBE5DC" />
          <ellipse cx="110" cy="118" rx="46" ry="8" fill="#E6BFA9" opacity="0.55" />
          <path d="M68 82c0-28 22-40 42-36 20-4 42 8 42 36 0 25-19 36-42 36s-42-11-42-36z" fill="#C84B31" stroke="#241E1A" strokeWidth="3.2" />
          <path d="M84 68c4-9 12-13 20-12" stroke="#F8B195" strokeWidth="4" strokeLinecap="round" />
          <path d="M110 47c-6-10-18-8-22-2 9 2 14 7 15 11 4-5 7-5 7-9zm0 0c6-10 18-8 22-2-9 2-14 7-15 11-4-5-7-5-7-9z" fill="#5E804C" stroke="#241E1A" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M110 46c1-8 5-14 10-16" stroke="#241E1A" strokeWidth="3" strokeLinecap="round" />
          <circle cx="52" cy="48" r="4" fill="#D99B26" />
          <circle cx="170" cy="60" r="3" fill="#5E804C" />
          <circle cx="164" cy="108" r="4" fill="#3B627E" opacity="0.6" />
        </svg>
      );
    case 'doodle-lemon':
      return (
        <svg viewBox="0 0 220 150" className="w-full h-full" aria-hidden="true">
          <rect width="220" height="150" fill="#FCF2D4" />
          <ellipse cx="110" cy="120" rx="50" ry="8" fill="#DFC98B" opacity="0.55" />
          <circle cx="110" cy="78" r="38" fill="#E8B931" stroke="#241E1A" strokeWidth="3.2" />
          <circle cx="110" cy="78" r="30" fill="#FFFDF4" stroke="#241E1A" strokeWidth="1.5" />
          <path d="M110 53L110 103M85 78L135 78M92 60L128 96M128 60L92 96" stroke="#FCF2D4" strokeWidth="4" />
          <circle cx="110" cy="78" r="24" fill="#F2CB4E" opacity="0.7" />
          <path d="M110 53L110 103M85 78L135 78M92 60L128 96M128 60L92 96" stroke="#FFFDF4" strokeWidth="3.5" />
          <path d="M148 44c12-4 20 3 18 13-11 2-18-3-18-13z" fill="#5E804C" stroke="#241E1A" strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="56" cy="54" r="3.5" fill="#C84B31" opacity="0.75" />
          <circle cx="168" cy="100" r="3" fill="#3B627E" opacity="0.6" />
        </svg>
      );
    case 'doodle-herbs':
      return (
        <svg viewBox="0 0 220 150" className="w-full h-full" aria-hidden="true">
          <rect width="220" height="150" fill="#E7EFE1" />
          <ellipse cx="110" cy="122" rx="44" ry="7" fill="#B8CAAE" opacity="0.6" />
          <path d="M110 120C108 92 108 62 112 30" stroke="#241E1A" strokeWidth="3" strokeLinecap="round" />
          <path d="M110 92c-18-2-28-14-26-26 14-2 26 8 26 26z" fill="#5E804C" stroke="#241E1A" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M110 82c18-2 28-14 26-26-14-2-26 8-26 26z" fill="#6D9458" stroke="#241E1A" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M110 62c-16-2-24-13-22-23 12-1 22 7 22 23z" fill="#6D9458" stroke="#241E1A" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M111 52c16-2 23-12 21-21-12-1-21 7-21 21z" fill="#5E804C" stroke="#241E1A" strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="62" cy="48" r="4" fill="#D99B26" />
          <circle cx="158" cy="96" r="3.5" fill="#C84B31" opacity="0.7" />
        </svg>
      );
    case 'doodle-salt':
      return (
        <svg viewBox="0 0 220 150" className="w-full h-full" aria-hidden="true">
          <rect width="220" height="150" fill="#E5EEF4" />
          <ellipse cx="110" cy="116" rx="48" ry="8" fill="#B6C8D6" opacity="0.6" />
          <path d="M62 72h96c-2 26-19 42-48 42s-46-16-48-42z" fill="#3B627E" stroke="#241E1A" strokeWidth="3.2" strokeLinejoin="round" />
          <ellipse cx="110" cy="72" rx="48" ry="11" fill="#FFFDF8" stroke="#241E1A" strokeWidth="3" />
          <path d="M74 88c24 8 48 8 72 0" stroke="#E5EEF4" strokeWidth="3" strokeLinecap="round" />
          <circle cx="98" cy="70" r="2.5" fill="#3B627E" opacity="0.5" />
          <circle cx="116" cy="72" r="2" fill="#3B627E" opacity="0.45" />
          <path d="M90 54l4-6M110 49v-8M130 54l-4-6" stroke="#3B627E" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="166" cy="52" r="4" fill="#D99B26" />
          <circle cx="54" cy="96" r="3" fill="#C84B31" opacity="0.7" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 220 150" className="w-full h-full" aria-hidden="true">
          <rect width="220" height="150" fill="#F7E7DA" />
          <ellipse cx="110" cy="116" rx="52" ry="8" fill="#DEC4AE" opacity="0.65" />
          <path d="M150 86l38-10" stroke="#241E1A" strokeWidth="8" strokeLinecap="round" />
          <path d="M150 86l38-10" stroke="#C84B31" strokeWidth="4" strokeLinecap="round" />
          <path d="M58 76h96l-6 26c-3 8-11 12-22 12H86c-11 0-19-4-22-12l-6-26z" fill="#C84B31" stroke="#241E1A" strokeWidth="3.2" strokeLinejoin="round" />
          <path d="M84 56c-5-8 2-15 0-21M106 53c-5-9 3-14 2-20M128 56c-4-7 2-12 2-17" stroke="#D99B26" strokeWidth="3" strokeLinecap="round" />
          <circle cx="56" cy="46" r="3.5" fill="#5E804C" />
          <circle cx="164" cy="42" r="3" fill="#3B627E" opacity="0.7" />
        </svg>
      );
  }
};

export const RecipeCover: React.FC<{
  coverImageKey?: string;
  title: string;
  className?: string;
}> = ({ coverImageKey = 'doodle-skillet', title, className = '' }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const imgUrl = COVER_ART_MAP[coverImageKey];

  if (imgUrl && !imgFailed) {
    return (
      <div className={`relative overflow-hidden bg-linen ${className}`}>
        <img
          src={imgUrl}
          alt={`Hand-drawn illustration of ${title}`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <DoodleArtwork variant={coverImageKey} />
    </div>
  );
};
