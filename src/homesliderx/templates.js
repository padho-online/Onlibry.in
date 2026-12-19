import { BACKGROUND_FIELDS, DEVICES, OFFICIAL_LOGO, blankBanner, defaults, emptyLayout, newElement } from './model.js';

export const LINK_DESTINATIONS = [
  ['Home', '/'], ['Read e-books', '/books'], ['Book collections', '/books?tab=collections'],
  ['PDF and study files', '/files'], ['Mock tests', '/mock-tests'], ['Quizzes', '/quizzes'],
  ['Onlibry blog', '/blog'], ['Current affairs', '/current-affairs'], ['Subscription plans', '/subscriptionx'],
  ['MBA Semester 1', '/books?tab=collections&semester=MBA+Semester+1'],
  ['MBA Semester 3', '/books?tab=collections&semester=MBA+Semester+3']
];

const campaigns = [
  ['Free E-Books Promotion', 'Library', 'Find your next free e-book', 'Read selected e-books online in the Onlibry Library.', 1, '#063c33', '#116e59', 'BOOKS', 'Browse e-books'],
  ['Semester Preparation', 'Academics', 'Make a plan for this semester', 'Open the library by semester and find your subjects.', 2, '#3b1b66', '#6548a0', 'STUDY', 'Find your semester'],
  ['Onlibry Library', 'Library', 'Your study library is open', 'Browse e-books and subject collections on Onlibry.', 1, '#142c4c', '#224e78', 'READ', 'Open the library'],
  ['Mock Test Promotion', 'Practice', 'Practise under exam conditions', 'Try timed mock tests and review your results.', 4, '#76293f', '#a04364', 'MOCK', 'Browse mock tests'],
  ['Quiz Promotion', 'Practice', 'Make time for a quick quiz', 'Build your confidence with topic-wise practice.', 5, '#433715', '#76500e', 'QUIZ', 'Explore quizzes'],
  ['Subscription Plans', 'Membership', 'Find a plan for your study routine', 'Compare the plans and benefits available on Onlibry.', 8, '#263564', '#465088', 'PLANS', 'Compare plans'],
  ['Special Offers', 'Membership', 'Explore available Onlibry offers', 'Check current plan details and eligibility.', 8, '#551c43', '#873160', 'OFFERS', 'View plans'],
  ['New Arrivals', 'Library', 'Discover new library additions', 'Browse the Onlibry e-book catalog.', 1, '#174634', '#32614f', 'NEW', 'Browse the library'],
  ['Current Affairs', 'Updates', 'Keep up with current affairs', 'Read the latest updates and study notes.', 7, '#12374d', '#235b71', 'TODAY', 'Read updates'],
  ['Exam Announcements', 'Updates', 'Plan for your next exam', 'Use exam practice resources while you prepare.', 4, '#624322', '#825633', 'EXAMS', 'Explore practice'],
  ['University Collections', 'Academics', 'Find your university collection', 'Browse the library collections by university.', 2, '#3e3056', '#674e80', 'CAMPUS', 'Open collections'],
  ['Free Study Materials', 'Library', 'Find free study materials', 'Browse the PDF library for available free files.', 3, '#174953', '#267080', 'FILES', 'Browse study files'],
  ['Previous Year Question Papers', 'Practice', 'Work through previous year papers', 'Find question papers and study files.', 3, '#542b2a', '#854440', 'PAPERS', 'Browse files'],
  ['Product Showcase', 'Library', 'Read with Onlibry', 'Discover reader tools and subject collections.', 1, '#3b375b', '#535181', 'READ', 'Explore e-books'],
  ['Festival Promotion', 'Campaigns', 'Make room for a little reading', 'Visit the Onlibry Library during the festive break.', 1, '#61371c', '#874c28', 'FESTIVE', 'Visit the library'],
  ['Countdown Campaign', 'Campaigns', 'Get ready for the next campaign', 'Set the campaign date before publishing.', 8, '#242b4f', '#463c76', 'SOON', 'Explore plans'],
  ['Multiple CTA Banner', 'Campaigns', 'Read. Practise. Repeat.', 'Choose your next study activity.', 1, '#114336', '#1c6955', 'STUDY', 'Read e-books'],
  ['Minimal Typography', 'Campaigns', 'A little study, every day.', 'Explore resources for your next study session.', 1, '#151f32', '#283c4c', '', 'Browse the library'],
  ['Full Image Banner', 'Campaigns', 'Explore the Onlibry Library', 'Replace the background image with campaign artwork.', 1, '#162930', '#1d444d', '', 'Visit the library'],
  ['Blank Canvas', 'Campaigns'],
  ['MBA Semester 1 Free E-Books', 'MBA', 'MBA Semester 1', 'Explore free online e-books and find titles for your first-semester subjects.', 9, '#103f31', '#246451', 'MBA', 'Browse Semester 1'],
  ['MBA Semester 3 Free E-Books', 'MBA', 'MBA Semester 3', 'Explore free online e-books for your third-semester subjects in the Onlibry Library.', 10, '#24395f', '#3b6189', 'MBA', 'Browse Semester 3']
];

function campaign(record, index) {
  const [name, category, headline, description, link, base, accent, badge, cta] = record;
  const banner = blankBanner(name);
  for (const [device, [width, height]] of Object.entries(DEVICES)) {
    const layout = emptyLayout(device);
    banner.layouts[device] = layout;
    if (!headline) continue;
    const mobile = device === 'mobile';
    const tablet = device === 'tablet';
    const left = mobile ? 22 : tablet ? 36 : 70;
    const textWidth = mobile ? width - 44 : Math.floor(width * (index === 17 ? .82 : .65)) - left;
    const logoSize = mobile ? 34 : 44;
    layout.backgrounds = [
      { ...defaults(BACKGROUND_FIELDS), fill: base, gradient: index % 4 === 0 ? 'radial' : 'linear', gradientEnd: accent },
      ...(index === 18 ? [{ ...defaults(BACKGROUND_FIELDS), kind: 'image', src: OFFICIAL_LOGO, fit: 'contain', focalX: 95, opacity: .25 }] : []),
      { ...defaults(BACKGROUND_FIELDS), kind: 'pattern', pattern: ['dots', 'lines', 'checks'][index % 3], fill: '#ffffff', opacity: .06 }
    ];
    if (index !== 17 && index !== 18) {
      const decoration = index % 3;
      layout.elements.push(
        newElement('shape', { name: 'Accent shape', x: Math.round(width * .73), y: mobile ? 10 : 48, w: Math.round(width * .23), h: mobile ? 69 : height - 96,
          radius: decoration ? 20 : 100, fill: '#ffffff', opacity: .12, shape: ['ellipse', 'rectangle', 'diamond'][decoration], rotation: decoration * 8 }),
        newElement('shape', { name: 'Accent outline', x: Math.round(width * .78), y: mobile ? 6 : 70, w: Math.round(width * .23), h: mobile ? 74 : height - 120,
          radius: 22, border: 2, borderColor: '#ffffff', opacity: .2, rotation: 12 })
      );
    }
    layout.elements.push(newElement('image', { name: 'Official Onlibry logo', src: OFFICIAL_LOGO, alt: 'Onlibry', fit: 'contain',
      x: left, y: mobile ? 18 : 30, w: logoSize, h: logoSize, radius: 8 }));
    if (badge) layout.elements.push(newElement('badge', { name: 'Campaign label', text: badge, x: left + logoSize + 10,
      y: mobile ? 22 : 38, fill: '#111827', color: '#ffffff', w: mobile ? 92 : 130, fontSize: mobile ? 11 : 16, letterSpacing: 2 }));
    layout.elements.push(newElement('heading', { name: 'Campaign heading', x: left, y: mobile ? 70 : 83, w: textWidth,
      h: mobile ? 84 : 115, fontSize: mobile ? 32 : tablet ? 40 : device === 'laptop' ? 45 : 64, text: headline, font: index % 5 === 2 ? 'serif' : 'system', vertical: 'center' }));
    layout.elements.push(newElement('paragraph', { name: 'Campaign description', x: left, y: mobile ? 156 : 207,
      w: textWidth, h: mobile ? 64 : 53, fontSize: mobile ? 16 : tablet ? 18 : 23, text: description }));
    layout.elements.push(newElement('button', { name: 'Primary action', x: left, y: mobile ? (index === 15 ? 240 : 226) : height - 76, w: mobile ? 187 : 230,
      h: mobile ? 43 : 52, widthMode: index === 16 ? 'fixed' : 'auto', padding: 12, text: cta, href: LINK_DESTINATIONS[link][1],
      icon: '→', iconPosition: 'after', fontSize: mobile ? 15 : 20, color: base, hoverFill: '#e2f5e8', interaction: 'lift' }));
    if (index === 16) layout.elements.push(newElement('button', { name: 'Secondary action', x: left + (mobile ? 197 : 244), y: mobile ? 226 : height - 76,
      w: mobile ? 125 : 170, h: mobile ? 43 : 52, text: 'Try a quiz', href: '/quizzes', color: '#ffffff', variant: 'outline', fontSize: mobile ? 14 : 18 }));
    if (index === 15) layout.elements.push(newElement('countdown', { name: 'Campaign countdown', x: left, y: mobile ? 207 : 259,
      w: textWidth, h: 29, font: 'mono', color: '#ffdf9c', target: '', fontSize: mobile ? 19 : 24 }));
  }
  return { id: 'starter-' + index, name, category, kind: 'template', content: banner };
}

let library;
export function builtInTemplates() {
  library ??= campaigns.map(campaign);
  return library;
}

export function brandElements() {
  return [
    newElement('image', { name: 'Official Onlibry logo', src: OFFICIAL_LOGO, alt: 'Onlibry', fit: 'contain', w: 70, h: 70 }),
    newElement('button', { name: 'Onlibry primary button', text: 'Explore Onlibry', href: '/books', color: '#ffffff', fill: '#047857', hoverFill: '#065f46' }),
    newElement('heading', { name: 'Onlibry heading style', color: '#ffffff', font: 'system', text: 'Onlibry Library' }),
    newElement('paragraph', { name: 'Onlibry body style', color: '#ecfdf5', font: 'system', text: 'Explore study resources.' })
  ];
}
export const PALETTE = ['#064e3b', '#047857', '#059669', '#f59e0b', '#172b26', '#ecfdf5', '#ffffff'];
