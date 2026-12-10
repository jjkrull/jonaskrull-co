import { t } from '@/i18n';
/**
 * Navigation Configuration
 *
 * Defines which pages appear in the site navigation and their display order.
 * Astro handles routing via the filesystem — this only controls nav menus.
 *
 * The design has no visible nav bar: the header is the wordmark and a "Menu"
 * button, and these items are what the overlay menu opens onto.
 */

export interface NavItem {
  label: string;
  href: string;
  order: number;
}

export const navItems: NavItem[] = [
  { label: t.nav.about, href: '/about', order: 1 },
  { label: t.nav.projects, href: '/projects', order: 2 },
  { label: t.nav.contact, href: '/contact', order: 4 },
];

/**
 * Get navigation items sorted by order
 */
export function getNavItems(): NavItem[] {
  return [...navItems].sort((a, b) => a.order - b.order);
}
