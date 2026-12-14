import type { Prisma } from '../generated/prisma/client.js';

/** Fields needed to render a marketplace card. */
export const noteCardInclude = {
  course: { select: { id: true, code: true, name: true, university: { select: { id: true, name: true, shortName: true } } } },
  subject: { select: { id: true, name: true, slug: true, category: { select: { id: true, name: true, slug: true } } } },
  author: { select: { id: true, profile: { select: { fullName: true } } } },
  tags: { select: { tag: { select: { name: true } } } },
  files: { where: { kind: 'ORIGINAL', status: 'VERIFIED' }, select: { mimeType: true }, take: 1 },
} satisfies Prisma.NoteInclude;

export type NoteWithCard = Prisma.NoteGetPayload<{ include: typeof noteCardInclude }>;

const fileType = (mime?: string) => (mime === 'application/pdf' ? 'PDF' : mime?.includes('wordprocessingml') ? 'DOCX' : mime?.includes('presentationml') ? 'PPTX' : null);

export function noteCard(n: NoteWithCard) {
  return {
    id: n.id,
    title: n.title,
    description: n.description,
    status: n.status,
    accessType: n.accessType,
    price: n.price,
    coverPalette: n.coverPalette,
    pageCount: n.pageCount,
    fileType: fileType(n.files[0]?.mimeType),
    downloadCount: n.downloadCount,
    ratingAvg: Math.round(n.ratingAvg * 10) / 10,
    ratingCount: n.ratingCount,
    semester: n.semester,
    academicYear: n.academicYear,
    language: n.language,
    publishedAt: n.publishedAt,
    updatedAt: n.updatedAt,
    course: { id: n.course.id, code: n.course.code, name: n.course.name },
    university: n.course.university,
    subject: { id: n.subject.id, name: n.subject.name, slug: n.subject.slug },
    category: n.subject.category,
    author: { id: n.author.id, fullName: n.author.profile?.fullName ?? 'BombaNotes member' },
    tags: n.tags.map((t) => t.tag.name),
  };
}

export const resourceInclude = {
  source: { select: { id: true, name: true, institution: true, homepageUrl: true } },
  subject: { select: { id: true, name: true, slug: true, category: { select: { id: true, name: true, slug: true } } } },
  course: { select: { id: true, code: true, name: true } },
} satisfies Prisma.ResourceInclude;

export type ResourceWithInclude = Prisma.ResourceGetPayload<{ include: typeof resourceInclude }>;

export function resourceDto(r: ResourceWithInclude) {
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    authors: r.authors,
    url: r.url,
    resourceType: r.resourceType,
    licenseName: r.licenseName,
    licenseUrl: r.licenseUrl,
    attribution: r.attribution,
    redistributionAllowed: r.redistributionAllowed,
    linkOnly: r.linkOnly,
    status: r.status,
    verifiedAt: r.verifiedAt,
    source: r.source,
    subject: { id: r.subject.id, name: r.subject.name, slug: r.subject.slug },
    category: r.subject.category,
    course: r.course,
  };
}
