/** Shapes returned by the BombaNotes API. */
export type Role = 'STUDENT' | 'CONTRIBUTOR' | 'ADMIN';
export type NoteStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'ARCHIVED';
export type AccessType = 'FREE' | 'PREMIUM';
export type AccessBasis = 'FREE' | 'OWNER' | 'PURCHASE' | 'SUBSCRIPTION' | 'ADMIN';

export interface Ref {
  id: string;
  name: string;
}

export interface Me {
  id: string;
  email: string;
  role: Role;
  emailVerified: boolean;
  createdAt: string;
  profile: { fullName: string; university: Ref | null; faculty: Ref | null; major: string | null; studentId: string | null; bio: string | null } | null;
  subscription: { active: boolean; currentPeriodEnd: string | null };
  unreadNotifications: number;
}

export interface NoteCardData {
  id: string;
  title: string;
  description: string;
  status: NoteStatus;
  accessType: AccessType;
  price: number;
  coverPalette: number;
  pageCount: number | null;
  fileType: 'PDF' | 'DOCX' | 'PPTX' | null;
  downloadCount: number;
  ratingAvg: number;
  ratingCount: number;
  semester: number;
  academicYear: string;
  language: string;
  publishedAt: string | null;
  updatedAt: string;
  course: { id: string; code: string; name: string };
  university: { id: string; name: string; shortName: string | null };
  subject: { id: string; name: string; slug: string };
  category: { id: string; name: string; slug: string };
  author: { id: string; fullName: string };
  tags: string[];
  isFavorite?: boolean;
  purchased?: boolean;
  isMine?: boolean;
  rejectionReason?: string | null;
  submittedAt?: string | null;
}

export interface NoteDetailData extends NoteCardData {
  faculty: Ref | null;
  author: { id: string; fullName: string; major: string | null; university: string | null };
  deleted: boolean;
  file: { fileType: string | null; sizeBytes: number | null; pageCount: number | null; originalName: string | null } | null;
  preview: { available: boolean; pages: number };
  viewer: {
    access: AccessBasis | null;
    isAuthor: boolean;
    isAdmin: boolean;
    isFavorite: boolean;
    purchased: boolean;
    subscriptionActive: boolean;
    canReview: boolean;
    myReview: { rating: number; comment: string | null } | null;
  };
}

export interface Review {
  id: string;
  rating: number;
  comment: string | null;
  createdAt: string;
  author: string;
  verified: boolean;
}

export interface ResourceData {
  id: string;
  title: string;
  description: string;
  authors: string;
  url: string;
  resourceType: string;
  licenseName: string;
  licenseUrl: string | null;
  attribution: string;
  redistributionAllowed: boolean;
  linkOnly: boolean;
  verifiedAt: string | null;
  source: { id: string; name: string; institution: string; homepageUrl: string };
  subject: { id: string; name: string; slug: string };
  category: { id: string; name: string; slug: string };
  course: { id: string; code: string; name: string } | null;
}

export interface University {
  id: string;
  name: string;
  slug: string;
  shortName: string | null;
  faculties: { id: string; name: string; slug: string }[];
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  subjects: { id: string; name: string; slug: string; noteCount: number; resourceCount: number }[];
}

export interface Course {
  id: string;
  code: string;
  name: string;
  suggestedSemester: number | null;
  university: { id: string; name: string; shortName: string | null };
  subjects: { id: string; name: string; slug: string }[];
  noteCount: number;
  resourceCount: number;
}

export interface Payment {
  id: string;
  merchantOrderId: string;
  purpose: 'NOTE_PURCHASE' | 'SUBSCRIPTION';
  amount: number;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED' | 'CANCELED';
  paymentMethod: string | null;
  paymentUrl: string | null;
  expiresAt: string | null;
  paidAt: string | null;
  createdAt: string;
  note: { id: string; title: string } | null;
}

export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}
