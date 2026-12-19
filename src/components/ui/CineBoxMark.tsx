import React from 'react';
import Svg, { Path } from 'react-native-svg';
import { THEME } from '@/constants/theme';

interface CineBoxMarkProps {
  size?: number;
}

/** Shared geometric C-play brand emblem used across Home, top navigation rail, and Splash. */
export function CineBoxMark({ size = 19 }: CineBoxMarkProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Path
        fill={THEME.colors.text}
        d="M 180 44 L 80 44 C 54 44 40 58 40 84 L 40 172 C 40 198 54 212 80 212 L 180 212 C 186.6 212 192 206.6 192 200 L 192 188 C 192 181.4 186.6 176 180 176 L 90 176 C 82 176 78 172 78 164 L 78 92 C 78 84 82 80 90 80 L 180 80 C 186.6 80 192 74.6 192 68 L 192 56 C 192 49.4 186.6 44 180 44 Z"
      />
      <Path
        fill={THEME.colors.primary}
        d="M 122 89.2 C 117 86.2 112 89.6 112 95.4 L 112 160.6 C 112 166.4 117 169.8 122 166.8 L 207.2 133.2 C 213.6 130.6 213.6 125.4 207.2 122.8 Z"
      />
    </Svg>
  );
}
