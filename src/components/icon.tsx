import { FontAwesomeIcon, type FontAwesomeIconProps } from '@fortawesome/react-fontawesome';

/** Decorative Font Awesome icon; pair it with visible text or an accessible name. */
export function Icon(props: FontAwesomeIconProps) {
  return <FontAwesomeIcon aria-hidden="true" {...props} />;
}
