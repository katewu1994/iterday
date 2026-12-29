import { useT } from '@/i18n/language';
import type { Priority } from '@/domain/types';

// Font Awesome 4.7.0 glyphs by Dave Gandy, SIL OFL 1.1.
// Source and license: public/licenses/font-awesome-4.7.0.txt.
const glyphs = {
  low: {
    width: 1152,
    path: 'M1075 672q0 -13 -10 -23l-466 -466q-10 -10 -23 -10t-23 10l-466 466q-10 10 -10 23t10 23l50 50q10 10 23 10t23 -10l393 -393l393 393q10 10 23 10t23 -10l50 -50q10 -10 10 -23zM1075 1056q0 -13 -10 -23l-466 -466q-10 -10 -23 -10t-23 10l-466 466q-10 10 -10 23 t10 23l50 50q10 10 23 10t23 -10l393 -393l393 393q10 10 23 10t23 -10l50 -50q10 -10 10 -23z',
  },
  medium: {
    width: 1408,
    path: 'M1408 800v-192q0 -40 -28 -68t-68 -28h-1216q-40 0 -68 28t-28 68v192q0 40 28 68t68 28h1216q40 0 68 -28t28 -68z',
  },
  high: {
    width: 1152,
    path: 'M1075 224q0 -13 -10 -23l-50 -50q-10 -10 -23 -10t-23 10l-393 393l-393 -393q-10 -10 -23 -10t-23 10l-50 50q-10 10 -10 23t10 23l466 466q10 10 23 10t23 -10l466 -466q10 -10 10 -23zM1075 608q0 -13 -10 -23l-50 -50q-10 -10 -23 -10t-23 10l-393 393l-393 -393 q-10 -10 -23 -10t-23 10l-50 50q-10 10 -10 23t10 23l466 466q10 10 23 10t23 -10l466 -466q10 -10 10 -23z',
  },
};

export function PriorityIcon({ priority }: { priority: Priority }) {
  const t = useT();
  const glyph = glyphs[priority];
  const label = t(
    ({ low: 'Low priority', medium: 'Medium priority', high: 'High priority' } as const)[priority],
  );
  return (
    <span className={`priority priority-${priority}`} role="img" aria-label={label} title={label}>
      <svg
        width="18"
        height="18"
        viewBox="0 0 1792 1792"
        fill="currentColor"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d={glyph.path}
          transform={`translate(${(1792 - glyph.width) / 2} 1536) scale(1 -1)`}
        />
      </svg>
    </span>
  );
}
