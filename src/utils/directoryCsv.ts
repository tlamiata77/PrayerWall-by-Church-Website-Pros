import type { DirectoryContact, DirectoryGroup, DirectoryMember } from '../types';
import { parseCSVToRows } from './csvParser';

/** The spreadsheet columns, in order. The template, the export and the import all use these. */
export const DIRECTORY_CSV_COLUMNS = [
  'Family or Person Name',
  'Role or Title',
  'Group',
  'Adult 1 Name',
  'Adult 1 Phone',
  'Adult 1 Email',
  'Publish Adult 1 Phone',
  'Publish Adult 1 Email',
  'Adult 2 Name',
  'Adult 2 Phone',
  'Adult 2 Email',
  'Publish Adult 2 Phone',
  'Publish Adult 2 Email',
  'Address',
  'Family Members',
  'Bio',
  'Show in Directory',
] as const;

const GROUPS: DirectoryGroup[] = ['Pastoral Staff', 'Ministry Leadership', 'Elders & Deacons', 'Worship & Tech', 'Congregation Members'];

const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const yesNo = (b: boolean) => (b ? 'Yes' : 'No');

const toCsv = (rows: string[][]) => '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

/** Starts a download of a CSV file in the browser */
export const downloadCsv = (fileName: string, rows: string[][]) => {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** A blank sheet with the columns and two example rows, for filling in */
export const directoryTemplateRows = (): string[][] => [
  [...DIRECTORY_CSV_COLUMNS],
  ['The Keens', '', 'Congregation Members', 'Brian Keen', '865-555-0101', 'brian@example.com', 'Yes', 'Yes', 'Mary Keen', '865-555-0102', '', 'Yes', 'No', '123 Main St, Alcoa, TN', 'Emma (10), Jake (7)', '', 'Yes'],
  ['Karen Gibson', 'Deacon', 'Elders & Deacons', 'Karen Gibson', '865-555-0103', 'karen@example.com', 'Yes', 'No', '', '', '', '', '', '', '', '', 'Yes'],
];

/** Every listing with all contact details and publish choices (staff only) */
export const directoryExportRows = (members: DirectoryMember[], hasAccount: (m: DirectoryMember) => boolean): string[][] => [
  [...DIRECTORY_CSV_COLUMNS, 'Has an Account'],
  ...members.map((m) => {
    const people: DirectoryContact[] = m.privateContacts?.length
      ? m.privateContacts
      : m.contacts.map((c) => ({ name: c.name, phone: c.phone || '', email: c.email || '', showPhone: Boolean(c.phone), showEmail: Boolean(c.email) }));
    const adult = (i: number) => {
      const c = people[i];
      return c ? [c.name, c.phone, c.email, c.phone ? yesNo(c.showPhone) : '', c.email ? yesNo(c.showEmail) : ''] : ['', '', '', '', ''];
    };
    return [
      m.name,
      m.roleTitle || '',
      m.group,
      ...adult(0),
      ...adult(1),
      m.address || '',
      m.familyMembers || '',
      m.bio || '',
      yesNo(m.isPublicInDirectory),
      yesNo(hasAccount(m)),
    ];
  }),
];

// ---------- import ----------

export interface ImportedListing {
  /** Spreadsheet row number, for messages */
  row: number;
  name: string;
  roleTitle: string;
  group: DirectoryGroup;
  contacts: DirectoryContact[];
  address: string;
  familyMembers: string;
  bio: string;
  isPublicInDirectory: boolean;
}

export interface DirectoryImportResult {
  listings: ImportedListing[];
  /** Rows that were skipped, with why */
  problems: string[];
  /** Columns that were recognised, for the preview */
  recognised: string[];
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// Other headings people commonly use for each column
const ALIASES: Record<string, string[]> = {
  'Family or Person Name': ['name', 'familyname', 'family', 'listing', 'listingname', 'familyorpersonname', 'household', 'fullname'],
  'Role or Title': ['role', 'title', 'roleortitle', 'position'],
  Group: ['group', 'ministrygroup', 'category'],
  'Adult 1 Name': ['adult1name', 'adult1', 'person1', 'person1name', 'firstadult', 'contact1name', 'husband', 'primaryname', 'primarycontact'],
  'Adult 1 Phone': ['adult1phone', 'phone', 'phone1', 'cell', 'cellphone', 'mobile', 'phonenumber', 'person1phone', 'contact1phone', 'primaryphone'],
  'Adult 1 Email': ['adult1email', 'email', 'email1', 'emailaddress', 'person1email', 'contact1email', 'primaryemail'],
  'Publish Adult 1 Phone': ['publishadult1phone', 'publishphone', 'showphone', 'adult1publishphone', 'listphone'],
  'Publish Adult 1 Email': ['publishadult1email', 'publishemail', 'showemail', 'adult1publishemail', 'listemail'],
  'Adult 2 Name': ['adult2name', 'adult2', 'person2', 'person2name', 'secondadult', 'contact2name', 'spouse', 'spousename', 'wife'],
  'Adult 2 Phone': ['adult2phone', 'phone2', 'spousephone', 'person2phone', 'contact2phone'],
  'Adult 2 Email': ['adult2email', 'email2', 'spouseemail', 'person2email', 'contact2email'],
  'Publish Adult 2 Phone': ['publishadult2phone', 'publishspousephone', 'adult2publishphone'],
  'Publish Adult 2 Email': ['publishadult2email', 'publishspouseemail', 'adult2publishemail'],
  Address: ['address', 'homeaddress', 'streetaddress', 'mailingaddress'],
  'Family Members': ['familymembers', 'children', 'kids', 'childrensnames', 'household members', 'others'],
  Bio: ['bio', 'notes', 'about'],
  'Show in Directory': ['showindirectory', 'show', 'visible', 'listed', 'includeindirectory', 'public'],
};

const isYes = (v: string) => /^(y|yes|true|1|x|✓|✔|publish|ok)$/i.test(v.trim());
const isNo = (v: string) => /^(n|no|false|0|hide|private)$/i.test(v.trim());

/** Reads a directory spreadsheet saved as CSV */
export const parseDirectoryCsv = (text: string): DirectoryImportResult => {
  const rows = parseCSVToRows(text.replace(/^﻿/, ''));
  if (rows.length < 2) return { listings: [], problems: ['The file has no rows under the heading row.'], recognised: [] };

  const header = rows[0].map(key);
  const col: Partial<Record<(typeof DIRECTORY_CSV_COLUMNS)[number], number>> = {};
  for (const name of DIRECTORY_CSV_COLUMNS) {
    const wanted = [key(name), ...ALIASES[name].map(key)];
    const idx = header.findIndex((h, i) => wanted.includes(h) && !Object.values(col).includes(i));
    if (idx >= 0) col[name] = idx;
  }

  const problems: string[] = [];
  if (col['Family or Person Name'] === undefined && col['Adult 1 Name'] === undefined) {
    return {
      listings: [],
      problems: ['Could not find a name column. The first row should have headings like "Family or Person Name". Download the template to see them.'],
      recognised: [],
    };
  }

  const listings: ImportedListing[] = [];
  rows.slice(1).forEach((r, i) => {
    const get = (name: (typeof DIRECTORY_CSV_COLUMNS)[number]) => (col[name] !== undefined ? (r[col[name]!] || '').trim() : '');
    const adult = (n: 1 | 2): DirectoryContact | null => {
      const name = get(`Adult ${n} Name`);
      const phone = get(`Adult ${n} Phone`);
      const email = get(`Adult ${n} Email`).replace(/^mailto:/i, '');
      if (!name && !phone && !email) return null;
      return { name, phone, email, showPhone: isYes(get(`Publish Adult ${n} Phone`)), showEmail: isYes(get(`Publish Adult ${n} Email`)) };
    };
    const contacts = [adult(1), adult(2)].filter((c): c is DirectoryContact => Boolean(c));
    const name = get('Family or Person Name') || contacts[0]?.name || '';
    // With only a name column, a single person's own name is the first adult's name
    // ("Karen Gibson"); a family name ("The Ramseys", "Smith Family") is left for staff to fill in
    const isFamilyName = /^the\s/i.test(name.trim()) || /\sfamily$/i.test(name.trim()) || !/\s/.test(name.trim());
    if (contacts[0] && !contacts[0].name && name && !isFamilyName) contacts[0].name = name;
    if (!name) {
      if (r.some((c) => c.trim())) problems.push(`Row ${i + 2}: no name, skipped.`);
      return;
    }
    if (contacts.length === 0) contacts.push({ name, phone: '', email: '', showPhone: false, showEmail: false });
    for (const c of contacts) {
      if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) problems.push(`Row ${i + 2} (${name}): "${c.email}" doesn't look like an email address.`);
    }
    const groupText = get('Group');
    const group = GROUPS.find((g) => key(g) === key(groupText)) || 'Congregation Members';
    const show = get('Show in Directory');
    listings.push({
      row: i + 2,
      name,
      roleTitle: get('Role or Title'),
      group,
      contacts,
      address: get('Address'),
      familyMembers: get('Family Members'),
      bio: get('Bio'),
      isPublicInDirectory: show ? !isNo(show) : true,
    });
  });

  return { listings, problems, recognised: DIRECTORY_CSV_COLUMNS.filter((c) => col[c] !== undefined) };
};
