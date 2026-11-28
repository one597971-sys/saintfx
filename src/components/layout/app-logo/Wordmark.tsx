// SAINT FX wordmark: letters are drawn as paths (no font dependency) so it renders the same
// everywhere. The I is a candlestick and the N is built from a red and a green candle.
// Letters use currentColor so the wordmark follows the light/dark theme.
type TWordmarkProps = {
    height?: number;
};

const GREEN = '#16a34a';
const RED = '#ef4444';

export const isSaintFxName = (name: string) => /^saint\s*fx$/i.test(name.trim());

export const Wordmark = ({ height = 26 }: TWordmarkProps) => (
    <svg
        className='app-header__wordmark'
        viewBox='-4 0 270 52'
        height={height}
        style={{ height: `${height}px`, width: 'auto', display: 'block' }}
        aria-hidden='true'
        focusable='false'
    >
        <g fill='none' stroke='currentColor' strokeWidth='6' strokeLinecap='round' strokeLinejoin='round'>
            <path d='M24 14C20 6 4 6 4 16C4 25 24 22 24 34C24 44 6 44 2 36' />
            <path transform='translate(32 0)' d='M2 44L14 8L26 44M7 32H21' />
            <path transform='translate(146 0)' d='M2 8H26M14 8V44' />
            <path transform='translate(188 0)' d='M4 44V8H24M4 26H20' />
            <path transform='translate(216 0)' d='M2 8L26 44M26 8L2 44' />
        </g>
        <g transform='translate(62 0)'>
            <line x1='12' y1='3' x2='12' y2='49' stroke={GREEN} strokeWidth='2.6' strokeLinecap='round' />
            <rect x='6' y='13' width='12' height='27' rx='2.5' fill={GREEN} />
        </g>
        <g transform='translate(94 0)'>
            <line x1='7' y1='14' x2='39' y2='38' stroke='currentColor' strokeWidth='5' strokeLinecap='round' />
            <line x1='7' y1='3' x2='7' y2='49' stroke={RED} strokeWidth='2.6' strokeLinecap='round' />
            <rect x='1' y='13' width='12' height='28' rx='2.5' fill={RED} />
            <line x1='39' y1='3' x2='39' y2='49' stroke={GREEN} strokeWidth='2.6' strokeLinecap='round' />
            <rect x='33' y='9' width='12' height='29' rx='2.5' fill={GREEN} />
        </g>
    </svg>
);
