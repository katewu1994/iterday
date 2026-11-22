import { config } from '@fortawesome/fontawesome-svg-core';

// Font Awesome's base CSS is imported into a cascade layer by styles.css,
// so the library must not inject an unlayered copy at runtime.
config.autoAddCss = false;
