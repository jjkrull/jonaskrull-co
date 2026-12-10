/**
 * What I do
 *
 * The rows on the homepage (Services.astro), one open at a time: the
 * owner's services, or anything else in a few parts. A closed row shows its
 * number, title and first paragraph; the open row adds the icon, the tags,
 * the other paragraphs and the link. Set show to false to leave the section
 * off the homepage.
 */

export interface ServiceCard {
  num: string;
  /** The title, in one or two parts; the row shows them on one line. */
  title: [string] | [string, string];
  /** A Lucide icon (lucide.dev/icons), shown in the open row. */
  icon: string;
  tags: string[];
  /** One or more paragraphs. A paragraph may hold a link written as
   *  [text](url), Markdown style; everything else is plain text. */
  desc: string | string[];
  /** Optional: a link under the text, e.g. to a blog post on the subject. */
  link?: { href: string; label: string };
}

export const services = {
  show: true,
  title: 'Services',
  blurb: 'Technical production for trade fairs, shows and events.',
  cards: [
  {
    "num": "01",
    "title": [
      "Technical",
      "Production Management"
    ],
    "icon": "clipboard-list",
    "tags": [
      "Planning",
      "Scheduling",
      "Coordination"
    ],
    "desc": [
      "As a Technical Production Manager, I oversee and coordinate all aspects of event production, from planning to execution. I ensure that technical requirements, including lighting, sound, and staging, are integrated seamlessly, while managing crews and timelines, to guarantee a successful and memorable event."
    ]
  },
  {
    "num": "02",
    "title": [
      "Lighting",
      "Design"
    ],
    "icon": "lightbulb",
    "tags": [
      "grandMA3",
      "Concepts",
      "Live operation"
    ],
    "desc": [
      "With extensive experience in lighting design, I create captivating and functional lighting solutions for various events, ranging from concerts and theater productions to corporate events and exhibitions. My designs enhance the atmosphere and highlight key elements, ensuring an engaging visual experience for attendees."
    ]
  },
  {
    "num": "03",
    "title": [
      "Network",
      "Engineering and Installation"
    ],
    "icon": "network",
    "tags": [
      "Show networks",
      "Exhibitor Wi-Fi",
      "Installation"
    ],
    "desc": [
      "I specialize in designing, implementing, and managing network infrastructure for events and exhibitions. My expertise guarantees seamless and reliable connectivity, catering to the needs of clients, exhibitors, and attendees alike, while ensuring optimal performance for presentations, demonstrations, and other event components."
    ]
  },
  {
    "num": "04",
    "title": [
      "Rigging",
      "and Stage Design"
    ],
    "icon": "construction",
    "tags": [
      "Rigging",
      "Truss",
      "Stage"
    ],
    "desc": [
      "As a skilled professional in rigging and stage design, I create safe and visually impressive stage setups for various events. I ensure that all elements, such as trussing, hoists, and staging, are installed securely and meet safety standards, while delivering a visually engaging platform for performances and presentations."
    ]
  },
  {
    "num": "05",
    "title": [
      "Technical",
      "Crew Management"
    ],
    "icon": "users",
    "tags": [
      "Crew",
      "Setup",
      "Teardown"
    ],
    "desc": [
      "With a strong background in managing technical crews, I coordinate and lead teams of professionals to execute all technical aspects of events, from setup to teardown. My focus on clear communication and efficient workflow ensures that your event runs smoothly and all technical elements are delivered to the highest standards."
    ]
  }
] as ServiceCard[],
};
