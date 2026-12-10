// Texte und Einstellungen für jonaskrull.co
import homeJson from '../content/site/home.json';
import aboutJson from '../content/site/about.json';
export const language = 'en';
export const brandColor: string = '#7b5cff'; // Kongo (Lee 181), wie das Licht der Bühne
export const darkOnly: boolean = false;
export const showcase: boolean = false;

// Startseite und Über-mich: gepflegt im CMS (/admin, Sammlung „Seitentexte“),
// gespeichert als JSON unter src/content/site/.
export const home = { ...homeJson, blog: { title: 'Notes', blurb: '' } };
export const about = aboutJson;

export const pages = {
  projects: {
    description: 'Projects by Jonas Krull, lighting designer in Frankfurt am Main.',
    blurb: 'Trade fairs, shows and productions.',
    noClient: 'Own production',
  },
  blog: { description: '', blurb: '' },
  contact: {
    description: 'Get in touch with Jonas Krull, lighting designer in Frankfurt am Main.',
    title: 'Let’s plan your event',
    accent: 'event',
    blurb: 'A trade fair stand, a show or an event that needs light, network and crew? Send me a message.',
  },
};

export const signOff = {
  title: ['Let’s plan', 'your event.'],
  text: 'A trade fair stand, a show or an event? Send me a message.',
  contactLabel: 'Start a conversation',
  whatsappLabel: 'WhatsApp me',
};

export const newsletter = { show: false, title: '', text: '' };

export const footer = { tagline: 'Lighting design & technical production' };
