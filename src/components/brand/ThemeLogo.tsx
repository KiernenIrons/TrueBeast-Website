import type { ImgHTMLAttributes } from 'react';
import { useTheme } from '@/hooks/useTheme';

// The TrueBeast logos, swapped with the theme: a white outline with
// see-through letters in dark mode, a black outline in light mode.
// Files: public/assets/logos/{wordmark,tb}-outline-{white,black}.png

const SIZES = { wordmark: { width: 1000, height: 245 }, tb: { width: 512, height: 512 } };

interface Props extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  kind: 'wordmark' | 'tb';
}

export default function ThemeLogo({ kind, alt = '', ...rest }: Props) {
  const { isLight } = useTheme();
  return (
    <img
      src={`/assets/logos/${kind}-outline-${isLight ? 'black' : 'white'}.png`}
      alt={alt}
      {...SIZES[kind]}
      {...rest}
    />
  );
}
