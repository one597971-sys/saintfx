// SAINT wordmark (PNG artwork with the candle-and-flame I and a wick below). It is drawn as a CSS
// mask filled with currentColor, so it follows the light/dark theme automatically.
type TWordmarkProps = {
    height?: number;
};

const ASPECT = 924 / 436; // wordmark.png width / height

export const isSaintFxName = (name: string) => /^saint\s*fx$/i.test(name.trim());

export const Wordmark = ({ height = 36 }: TWordmarkProps) => (
    <span
        className='app-header__wordmark'
        aria-hidden='true'
        style={{
            display: 'block',
            height: `${height}px`,
            width: `${Math.round(height * ASPECT)}px`,
            backgroundColor: 'currentColor',
            WebkitMask: 'url(/wordmark.png) center / contain no-repeat',
            mask: 'url(/wordmark.png) center / contain no-repeat',
        }}
    />
);
