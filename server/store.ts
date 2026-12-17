import fs from 'node:fs';
import path from 'node:path';
import type {
  ApprovalAction,
  BackupStatus,
  College,
  Department,
  FacultyDepartmentApprovalStatus,
  NotificationType,
  ProgrammeLevel,
  RequestStatus,
  ResourceCategory,
  ResourceStatus,
  ResourceVersionStatus,
  Semester,
  Subject,
  UserRole,
} from '../src/types.ts';
import { generateAcademicPdf } from './pdfGenerator.ts';
import { ensureUploadsDir, writeUploadFile } from './security.ts';

export interface StoredUser {
  id: number;
  college_id: number;
  full_name: string;
  email: string;
  password_hash: string; // Empty string for non-loginable seeded contributor attribution rows
  role: UserRole;
  department_id: number | null;
  authorised_department_ids?: number[];
  semester_id: number | null;
  enrollment_no: string | null;
  email_verified: boolean;
  email_verified_at: string | null;
  is_active: boolean;
  created_at: string;
}

export interface StoredResource {
  id: number;
  college_id: number;
  title: string;
  description: string;
  department_id: number;
  semester_id: number;
  subject_id: number;
  category_id: number;
  academic_year: string;
  keywords: string;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
  file_size: number;
  uploaded_by: number;
  status: ResourceStatus;
  rejection_comment: string | null;
  download_count: number;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface StoredRequest {
  id: number;
  college_id: number;
  student_id: number;
  department_id: number;
  semester_id: number;
  subject_id: number;
  category_id: number;
  title: string;
  description: string;
  status: RequestStatus;
  staff_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface StoredFavourite {
  id: number;
  college_id: number;
  user_id: number;
  resource_id: number;
  created_at: string;
}

export interface StoredDownload {
  id: number;
  college_id: number;
  user_id: number;
  resource_id: number;
  downloaded_at: string;
}

export interface StoredApprovalHistory {
  id: number;
  college_id: number;
  resource_id: number;
  reviewer_id: number;
  action: ApprovalAction;
  comment: string | null;
  created_at: string;
}

export interface StoredFacultyDepartmentAssignment {
  assignment_id: number;
  college_id: number;
  faculty_id: number;
  department_id: number;
  approval_status: FacultyDepartmentApprovalStatus;
  approved_by: number | null;
  approved_at: string | null;
  created_at: string;
}

export interface StoredResourceVersion {
  id: number;
  college_id: number;
  resource_id: number;
  version_number: number;
  title: string;
  description: string;
  category_id: number;
  academic_year: string;
  keywords: string;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
  file_size: number;
  uploaded_by: number;
  status: ResourceVersionStatus;
  reviewed_by: number | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
  change_notes: string | null;
  created_at: string;
}

export interface StoredVerificationToken {
  id: number;
  college_id: number;
  user_id: number;
  email: string;
  token_hash: string;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

export interface StoredPasswordResetToken {
  id: number;
  college_id: number;
  user_id: number;
  email: string;
  token_hash: string;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

export interface StoredNotification {
  id: number;
  college_id: number;
  user_id: number;
  type: NotificationType;
  title: string;
  message: string;
  link_section: string | null;
  related_id: number | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface StoredBackupRecord {
  id: number;
  college_id: number;
  backup_name: string;
  created_by: number | null;
  created_by_name: string;
  status: BackupStatus;
  includes_database: boolean;
  includes_uploads: boolean;
  file_count: number;
  total_size_bytes: number;
  storage_key: string;
  error_message: string | null;
  created_at: string;
  restored_at: string | null;
  restored_by: number | null;
  restored_by_name: string | null;
}

export interface StoredAuditLog {
  id: number;
  college_id: number;
  actor_id: number | null;
  actor_name: string;
  actor_role: UserRole | 'SYSTEM';
  action: string;
  target_type: string;
  target_id: number | null;
  details: string;
  created_at: string;
}

export interface StoredRevokedSession {
  jti: string;
  exp: number;
}

export interface DatabaseState {
  counters: Record<string, number>;
  colleges: College[];
  users: StoredUser[];
  departments: Department[];
  faculty_department_assignments: StoredFacultyDepartmentAssignment[];
  semesters: Semester[];
  subjects: Subject[];
  resource_categories: ResourceCategory[];
  resources: StoredResource[];
  resource_versions: StoredResourceVersion[];
  resource_requests: StoredRequest[];
  favourites: StoredFavourite[];
  downloads: StoredDownload[];
  approval_history: StoredApprovalHistory[];
  email_verification_tokens: StoredVerificationToken[];
  password_reset_tokens: StoredPasswordResetToken[];
  notifications: StoredNotification[];
  backup_records: StoredBackupRecord[];
  audit_logs: StoredAuditLog[];
  revoked_sessions: StoredRevokedSession[];
}

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const DB_FILE = path.resolve(DATA_DIR, 'campus_resource_hub.json');

let state: DatabaseState | null = null;

export function deriveAcademicYear(isoDate?: string): string {
  const dt = isoDate ? new Date(isoDate) : new Date();
  const year = Number.isNaN(dt.getTime()) ? new Date().getFullYear() : dt.getFullYear();
  const month = Number.isNaN(dt.getTime()) ? new Date().getMonth() : dt.getMonth();
  // Indian college academic year runs June (month 5) through May
  const startYear = month >= 5 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

function nextId(db: DatabaseState, table: string): number {
  const current = db.counters[table] ?? 0;
  db.counters[table] = current + 1;
  return db.counters[table];
}

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86400 * 1000).toISOString();
}

interface OfficialProgrammeSpec {
  code: string;
  name: string;
  level: ProgrammeLevel;
  duration_years: number;
  total_semesters: number;
  description: string;
}

const OFFICIAL_PROGRAMMES: OfficialProgrammeSpec[] = [
  {
    code: 'BA-ENG-H',
    name: 'B.A. English – Honours',
    level: 'UG',
    duration_years: 4,
    total_semesters: 8,
    description: 'British, American, Indian, and World Literature, Linguistics, and Academic Criticism.',
  },
  {
    code: 'BCOM-H',
    name: 'B.Com – Honours',
    level: 'UG',
    duration_years: 4,
    total_semesters: 8,
    description: 'Financial Accounting, Taxation, Business Law, Auditing, and Banking.',
  },
  {
    code: 'BCOM-PA',
    name: 'B.Com (Professional Accounting)',
    level: 'UG',
    duration_years: 3,
    total_semesters: 6,
    description: 'Chartered Accounting foundations, Cost Management, Corporate Law, and Direct Taxes.',
  },
  {
    code: 'BBA-H',
    name: 'B.B.A – Honours',
    level: 'UG',
    duration_years: 4,
    total_semesters: 8,
    description: 'Organisational Management, Marketing, Human Resources, Finance, and Operations.',
  },
  {
    code: 'BCOM-CS-H',
    name: 'B.Com Corporate Secretaryship – Honours',
    level: 'UG',
    duration_years: 4,
    total_semesters: 8,
    description: 'Company Law, Secretarial Practice, Corporate Governance, and Securities Compliance.',
  },
  {
    code: 'BSC-PHY-H',
    name: 'B.Sc Physics – Honours',
    level: 'UG',
    duration_years: 4,
    total_semesters: 8,
    description: 'Classical Mechanics, Electromagnetism, Electronics, Quantum Physics, and Optics.',
  },
  {
    code: 'BSC-MAT-H',
    name: 'B.Sc Mathematics – Honours',
    level: 'UG',
    duration_years: 4,
    total_semesters: 8,
    description: 'Real & Complex Analysis, Linear Algebra, Differential Equations, and Numerical Methods.',
  },
  {
    code: 'BSC-CS-H',
    name: 'B.Sc Computer Science – Honours',
    level: 'UG',
    duration_years: 4,
    total_semesters: 8,
    description: 'Algorithms, Database Systems, Operating Systems, Computer Networks, and Software Engineering.',
  },
  {
    code: 'BCA-H',
    name: 'B.C.A – Honours',
    level: 'UG',
    duration_years: 4,
    total_semesters: 8,
    description: 'Application Development, Web Technologies, Database Design, and Enterprise Computing.',
  },
  {
    code: 'BSC-IT-H',
    name: 'B.Sc Information Technology – Honours',
    level: 'UG',
    duration_years: 4,
    total_semesters: 8,
    description: 'Web Systems Architecture, Cloud Computing, Information Security, and Data Engineering.',
  },
  {
    code: 'MSC-MAT',
    name: 'M.Sc Mathematics',
    level: 'PG',
    duration_years: 2,
    total_semesters: 4,
    description: 'Postgraduate studies in Topology, Functional Analysis, Measure Theory, and Fluid Dynamics.',
  },
  {
    code: 'MCOM',
    name: 'M.Com',
    level: 'PG',
    duration_years: 2,
    total_semesters: 4,
    description: 'Advanced Corporate Accounting, Financial Derivatives, Research Methodology, and Tax Planning.',
  },
  {
    code: 'MSC-CS',
    name: 'M.Sc Computer Science',
    level: 'PG',
    duration_years: 2,
    total_semesters: 4,
    description: 'Advanced Machine Learning, Distributed Systems, Compiler Optimization, and Research Projects.',
  },
  {
    code: 'MA-ENG',
    name: 'M.A. English',
    level: 'PG',
    duration_years: 2,
    total_semesters: 4,
    description: 'Postgraduate Literary Theory, Comparative Literature, Cultural Studies, and Research Writing.',
  },
];

const LEGACY_DEPT_MAP: Record<string, string> = {
  CSE: 'BSC-CS-H',
  IT: 'BSC-IT-H',
  ECE: 'BSC-PHY-H',
  ME: 'BSC-MAT-H',
};

function buildSeedState(): DatabaseState {
  ensureUploadsDir();
  const db: DatabaseState = {
    counters: {},
    colleges: [],
    users: [],
    departments: [],
    faculty_department_assignments: [],
    semesters: [],
    subjects: [],
    resource_categories: [],
    resources: [],
    resource_versions: [],
    resource_requests: [],
    favourites: [],
    downloads: [],
    approval_history: [],
    email_verification_tokens: [],
    password_reset_tokens: [],
    notifications: [],
    backup_records: [],
    audit_logs: [],
    revoked_sessions: [],
  };

  // 1. College (Tenant #1)
  const collegeId = nextId(db, 'colleges');
  const collegeName = 'SARADHA GANGADHARAN COLLEGE';
  db.colleges.push({
    id: collegeId,
    name: collegeName,
    code: 'SGC',
    domain: 'sgcpdy.com',
    plan: 'Campus Standard',
    created_at: isoDaysAgo(180),
  });

  // 2. Official 14 Programmes & Configurable Semesters
  const deptByCode: Record<string, number> = {};
  const semLookup: Record<string, number> = {};
  for (const spec of OFFICIAL_PROGRAMMES) {
    const id = nextId(db, 'departments');
    deptByCode[spec.code] = id;
    db.departments.push({
      id,
      college_id: collegeId,
      code: spec.code,
      name: spec.name,
      level: spec.level,
      duration_years: spec.duration_years,
      total_semesters: spec.total_semesters,
      is_active: true,
      description: spec.description,
      created_at: isoDaysAgo(170),
    });

    for (let num = 1; num <= spec.total_semesters; num++) {
      const semId = nextId(db, 'semesters');
      semLookup[`${spec.code}-${num}`] = semId;
      db.semesters.push({
        id: semId,
        college_id: collegeId,
        department_id: id,
        number: num,
        label: `Semester ${num}`,
        created_at: isoDaysAgo(165),
      });
    }
  }

  // 3. Subjects across official programmes
  const subjectSpecs = [
    { dept: 'BSC-CS-H', sem: 3, code: 'CS301', name: 'Data Structures & Algorithms', credits: 4 },
    { dept: 'BSC-CS-H', sem: 4, code: 'CS401', name: 'Software Engineering', credits: 3 },
    { dept: 'BSC-CS-H', sem: 5, code: 'CS501', name: 'Database Management Systems', credits: 4 },
    { dept: 'BSC-CS-H', sem: 5, code: 'CS502', name: 'Operating Systems', credits: 4 },
    { dept: 'BSC-CS-H', sem: 6, code: 'CS601', name: 'Computer Networks', credits: 4 },
    { dept: 'MSC-CS', sem: 2, code: 'MCS201', name: 'Machine Learning Fundamentals', credits: 4 },
    { dept: 'BSC-PHY-H', sem: 3, code: 'PH301', name: 'Analog Electronic Circuits', credits: 4 },
    { dept: 'BSC-PHY-H', sem: 5, code: 'PH501', name: 'Digital Signal Processing', credits: 4 },
    { dept: 'BSC-IT-H', sem: 5, code: 'IT501', name: 'Web Systems Architecture', credits: 4 },
    { dept: 'BSC-IT-H', sem: 6, code: 'IT602', name: 'Cloud Infrastructure & DevOps', credits: 3 },
    { dept: 'BSC-MAT-H', sem: 4, code: 'MA401', name: 'Differential Equations & Transforms', credits: 4 },
    { dept: 'BCA-H', sem: 3, code: 'BCA301', name: 'Object-Oriented Programming with Java', credits: 4 },
    { dept: 'BCOM-H', sem: 3, code: 'CM301', name: 'Corporate Accounting', credits: 4 },
    { dept: 'BA-ENG-H', sem: 3, code: 'EN301', name: 'British Literature & Criticism', credits: 4 },
  ];

  const subjectByCode: Record<string, Subject> = {};
  for (const s of subjectSpecs) {
    const id = nextId(db, 'subjects');
    const row: Subject = {
      id,
      college_id: collegeId,
      department_id: deptByCode[s.dept],
      semester_id: semLookup[`${s.dept}-${s.sem}`],
      code: s.code,
      name: s.name,
      credits: s.credits,
      created_at: isoDaysAgo(150),
    };
    subjectByCode[s.code] = row;
    db.subjects.push(row);
  }

  // 5. Resource Categories (all 7 from specification)
  const catSpecs = [
    { name: 'Lecture Notes', slug: 'lecture-notes', description: 'Structured unit-wise classroom lecture notes.' },
    {
      name: 'Previous Year Question Papers',
      slug: 'previous-year-question-papers',
      description: 'End-semester and mid-semester examination archives.',
    },
    { name: 'Lab Manuals', slug: 'lab-manuals', description: 'Practical experiment sheets, procedures, and viva guides.' },
    { name: 'Assignments', slug: 'assignments', description: 'Problem sets, coursework briefs, and tutorial sheets.' },
    { name: 'Presentations', slug: 'presentations', description: 'Faculty slide decks and seminar presentations.' },
    { name: 'Reference Materials', slug: 'reference-materials', description: 'Handbooks, datasheets, and supplementary texts.' },
    { name: 'Study Materials', slug: 'study-materials', description: 'Revision compendiums, formula sheets, and exam guides.' },
  ];

  const catBySlug: Record<string, number> = {};
  for (const c of catSpecs) {
    const id = nextId(db, 'resource_categories');
    catBySlug[c.slug] = id;
    db.resource_categories.push({
      id,
      college_id: collegeId,
      name: c.name,
      slug: c.slug,
      description: c.description,
      created_at: isoDaysAgo(160),
    });
  }

  // 6. Directory contributor attribution records (non-loginable — password_hash is empty)
  const faculty1Id = nextId(db, 'users');
  db.users.push({
    id: faculty1Id,
    college_id: collegeId,
    full_name: 'Dr. Meera Subramanian',
    email: 'meera.subramanian@sgcpdy.com',
    password_hash: '',
    role: 'FACULTY',
    department_id: deptByCode['BSC-CS-H'],
    authorised_department_ids: [deptByCode['BSC-CS-H'], deptByCode['BSC-IT-H'], deptByCode['MSC-CS']],
    semester_id: null,
    enrollment_no: 'FAC-CS-104',
    email_verified: true,
    email_verified_at: isoDaysAgo(140),
    is_active: true,
    created_at: isoDaysAgo(140),
  });

  const faculty2Id = nextId(db, 'users');
  db.users.push({
    id: faculty2Id,
    college_id: collegeId,
    full_name: 'Prof. Arvind Kulkarni',
    email: 'arvind.kulkarni@sgcpdy.com',
    password_hash: '',
    role: 'FACULTY',
    department_id: deptByCode['BSC-PHY-H'],
    authorised_department_ids: [deptByCode['BSC-PHY-H']],
    semester_id: null,
    enrollment_no: 'FAC-PHY-208',
    email_verified: true,
    email_verified_at: isoDaysAgo(135),
    is_active: true,
    created_at: isoDaysAgo(135),
  });

  const faculty3Id = nextId(db, 'users');
  db.users.push({
    id: faculty3Id,
    college_id: collegeId,
    full_name: 'Prof. Kavita Deshmukh',
    email: 'kavita.deshmukh@sgcpdy.com',
    password_hash: '',
    role: 'FACULTY',
    department_id: deptByCode['BSC-MAT-H'],
    authorised_department_ids: [deptByCode['BSC-MAT-H']],
    semester_id: null,
    enrollment_no: 'FAC-MAT-119',
    email_verified: true,
    email_verified_at: isoDaysAgo(120),
    is_active: true,
    created_at: isoDaysAgo(120),
  });

  // Seed many-to-many faculty_department_assignments (unique faculty_id + department_id)
  const seedAssignments: Array<{ facultyId: number; deptCodes: string[]; daysAgo: number }> = [
    { facultyId: faculty1Id, deptCodes: ['BSC-CS-H', 'BSC-IT-H', 'MSC-CS'], daysAgo: 140 },
    { facultyId: faculty2Id, deptCodes: ['BSC-PHY-H'], daysAgo: 135 },
    { facultyId: faculty3Id, deptCodes: ['BSC-MAT-H'], daysAgo: 120 },
  ];
  for (const spec of seedAssignments) {
    for (const dCode of spec.deptCodes) {
      const deptId = deptByCode[dCode];
      if (!deptId) continue;
      const ts = isoDaysAgo(spec.daysAgo);
      db.faculty_department_assignments.push({
        assignment_id: nextId(db, 'faculty_department_assignments'),
        college_id: collegeId,
        faculty_id: spec.facultyId,
        department_id: deptId,
        approval_status: 'APPROVED',
        approved_by: null,
        approved_at: ts,
        created_at: ts,
      });
    }
  }

  const student1Id = nextId(db, 'users');
  db.users.push({
    id: student1Id,
    college_id: collegeId,
    full_name: 'Rohan Nair',
    email: 'rohan.nair@gmail.com',
    password_hash: '',
    role: 'STUDENT',
    department_id: deptByCode['BSC-CS-H'],
    semester_id: semLookup['BSC-CS-H-5'],
    enrollment_no: null,
    email_verified: true,
    email_verified_at: isoDaysAgo(90),
    is_active: true,
    created_at: isoDaysAgo(90),
  });

  // 7. Seed Academic Resources with real generated PDFs on disk
  const resourceSeeds: Array<{
    subjectCode: string;
    categorySlug: string;
    title: string;
    description: string;
    filename: string;
    uploaderId: number;
    status: ResourceStatus;
    downloads: number;
    daysAgo: number;
    sections: Array<{ heading: string; body: string }>;
  }> = [
    {
      subjectCode: 'CS501',
      categorySlug: 'lecture-notes',
      title: 'Relational Normalization, BCNF & Transaction ACID Properties',
      description:
        'Complete Unit 3 & 4 lecture notes covering functional dependencies, lossless-join decomposition, 3NF/BCNF proofs, and two-phase locking protocols.',
      filename: 'CS501_Normalization_Transactions_Notes.pdf',
      uploaderId: faculty1Id,
      status: 'APPROVED',
      downloads: 184,
      daysAgo: 18,
      sections: [
        {
          heading: '1. Functional Dependencies and Canonical Covers',
          body: 'A functional dependency X -> Y holds on relation schema R if for every legal instance r(R), whenever two tuples agree on all attributes in X, they must also agree on all attributes in Y. Armstrong axioms (Reflexivity, Augmentation, Transitivity) provide a sound and complete inference system for computing attribute closures.',
        },
        {
          heading: '2. Third Normal Form (3NF) and Boyce-Codd Normal Form (BCNF)',
          body: 'A schema R is in BCNF with respect to a set F of functional dependencies if for every non-trivial FD X -> Y in F+, X is a superkey for R. BCNF eliminates all redundancy discoverable via functional dependencies while guaranteeing lossless join decomposition.',
        },
        {
          heading: '3. ACID Transactions and Concurrency Control',
          body: 'Database transactions uphold Atomicity, Consistency, Isolation, and Durability. Strict Two-Phase Locking (Strict 2PL) ensures conflict serializability and prevents cascading rollbacks by holding exclusive locks until commit or abort.',
        },
      ],
    },
    {
      subjectCode: 'CS502',
      categorySlug: 'previous-year-question-papers',
      title: 'Operating Systems End-Semester Question Paper Archive (2023-2025)',
      description:
        'Compiled university question papers with marking schemes covering CPU scheduling, deadlocks, virtual memory paging, and inode file systems.',
      filename: 'CS502_OS_PYQ_2023_2025.pdf',
      uploaderId: faculty1Id,
      status: 'APPROVED',
      downloads: 242,
      daysAgo: 12,
      sections: [
        {
          heading: 'Section A - Process Scheduling and Synchronization (20 Marks)',
          body: 'Q1. Compare Preemptive Shortest Remaining Time First (SRTF) and Round Robin (quantum = 4ms) for a workload of five arrival-staggered processes. Compute average waiting time and turnaround time.\nQ2. Implement a starvation-free Readers-Writers solution using counting semaphores.',
        },
        {
          heading: 'Section B - Deadlocks and Memory Management (20 Marks)',
          body: 'Q3. Apply Banker Algorithm to verify whether the given resource allocation snapshot is in a safe state and derive a valid safe sequence.\nQ4. For the page reference string 7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2 with 3 frames, evaluate page faults under FIFO, Optimal, and LRU replacement.',
        },
        {
          heading: 'Section C - Storage and File Systems (10 Marks)',
          body: 'Q5. Explain multi-level indexed allocation in UNIX ext4 inodes and compute maximum file size for 4 KB blocks with 12 direct, 1 single-indirect, and 1 double-indirect pointers.',
        },
      ],
    },
    {
      subjectCode: 'CS301',
      categorySlug: 'lab-manuals',
      title: 'Data Structures Laboratory Manual - Trees, Graphs & Hashing',
      description:
        'Ten structured laboratory experiments in C/C++ with time-complexity analysis rubrics, sample test cases, and viva preparation questions.',
      filename: 'CS301_DSA_Lab_Manual_v2.pdf',
      uploaderId: faculty1Id,
      status: 'APPROVED',
      downloads: 156,
      daysAgo: 25,
      sections: [
        {
          heading: 'Experiment 04: AVL Balanced Binary Search Tree',
          body: 'Objective: Implement insertion, deletion, and LL/RR/LR/RL rotations maintaining balance factor in {-1, 0, +1}. Verify O(log n) worst-case lookup across 10,000 sequential insertions.',
        },
        {
          heading: 'Experiment 07: Dijkstra Shortest Path Using Min-Heap',
          body: 'Objective: Construct an adjacency list representation for a weighted directed graph and compute single-source shortest paths in O((V + E) log V) time.',
        },
        {
          heading: 'Viva Preparation & Submission Checklist',
          body: 'Include memory leak verification, asymptotic Big-O derivation for every function, and empirical timing charts comparing linear probing versus separate chaining hash tables.',
        },
      ],
    },
    {
      subjectCode: 'CS601',
      categorySlug: 'study-materials',
      title: 'Computer Networks Quick Revision Guide - TCP/IP & Routing',
      description:
        'Concise exam revision compendium covering CIDR subnetting, TCP congestion control (AIMD, Slow Start), OSPF, BGP, and TLS handshake.',
      filename: 'CS601_Networks_Revision_Guide.pdf',
      uploaderId: faculty1Id,
      status: 'APPROVED',
      downloads: 129,
      daysAgo: 9,
      sections: [
        {
          heading: '1. CIDR Addressing and Subnetting Formulas',
          body: 'For a /n IPv4 prefix, host bits h = 32 - n, yielding 2^h total addresses and (2^h - 2) usable host addresses for n <= 30. Longest-prefix match governs router forwarding table lookups.',
        },
        {
          heading: '2. TCP Congestion Control State Machine',
          body: 'Slow Start increases cwnd exponentially per RTT until ssthresh is reached. Congestion Avoidance grows linearly (+1 MSS per RTT). Triple duplicate ACK triggers Fast Retransmit and halves ssthresh.',
        },
      ],
    },
    {
      subjectCode: 'PH501',
      categorySlug: 'lecture-notes',
      title: 'Discrete Fourier Transform (DFT) & Radix-2 FFT Algorithms',
      description:
        'Step-by-step derivations of DIT and DIF butterfly diagrams, circular convolution, and FIR window filter design methods.',
      filename: 'PH501_DFT_FFT_Lecture_Notes.pdf',
      uploaderId: faculty2Id,
      status: 'APPROVED',
      downloads: 94,
      daysAgo: 15,
      sections: [
        {
          heading: '1. N-Point Discrete Fourier Transform',
          body: 'The N-point DFT transforms a finite-length discrete sequence x[n] into frequency samples X[k] = sum_{n=0}^{N-1} x[n] W_N^(kn), where W_N = exp(-j*2*pi/N) is the twiddle factor.',
        },
        {
          heading: '2. Decimation-in-Time (DIT) Radix-2 FFT',
          body: 'By recursively splitting even-indexed and odd-indexed samples, computational complexity drops from O(N^2) direct complex multiplications to (N/2) log2(N) butterfly operations.',
        },
      ],
    },
    {
      subjectCode: 'IT501',
      categorySlug: 'reference-materials',
      title: 'REST API Design, HTTP Caching & OWASP Security Reference',
      description:
        'Faculty curated reference manual covering idempotency, ETag caching, parameterized queries, CSRF defense, and role-based access design.',
      filename: 'IT501_Web_Architecture_Reference.pdf',
      uploaderId: faculty1Id,
      status: 'APPROVED',
      downloads: 112,
      daysAgo: 6,
      sections: [
        {
          heading: '1. Resource-Oriented REST Architecture',
          body: 'Use plural noun collection URIs, appropriate status codes (200, 201, 204, 400, 401, 403, 404, 409), and stateless bearer authentication for decoupled web clients.',
        },
        {
          heading: '2. Application Security Baseline',
          body: 'Always hash user credentials using memory-hard or salted KDFs (scrypt/Argon2), validate uploaded file magic bytes, isolate multi-tenant records by college_id, and serve protected assets through authorized endpoints.',
        },
      ],
    },
    {
      subjectCode: 'MA401',
      categorySlug: 'assignments',
      title: 'Differential Equations & Laplace Transforms Problem Set 3',
      description:
        'Graded problem set on second-order ODEs, Laplace inverse transforms, convolution theorem, and boundary value applications.',
      filename: 'MA401_Differential_Equations_Assignment_03.pdf',
      uploaderId: faculty3Id,
      status: 'APPROVED',
      downloads: 78,
      daysAgo: 11,
      sections: [
        {
          heading: 'Problem 1: Second-Order Linear Differential Equations',
          body: 'Solve y\'\' + 4y\' + 13y = e^(-2t) cos(3t) subject to initial conditions y(0) = 1 and y\'(0) = 0 using Laplace transforms.',
        },
        {
          heading: 'Problem 2: Convolution Theorem Application',
          body: 'Evaluate the inverse Laplace transform of s / ((s^2 + a^2)^2) via the convolution integral and verify using differentiation with respect to parameter a.',
        },
      ],
    },
    {
      subjectCode: 'MCS201',
      categorySlug: 'presentations',
      title: 'Regularization, Bias-Variance Tradeoff & Gradient Descent Slides',
      description:
        'Lecture deck submitted for administrator review covering L1/L2 penalties, k-fold cross-validation, and Adam optimizer dynamics.',
      filename: 'MCS201_ML_Regularization_Slides.pdf',
      uploaderId: faculty1Id,
      status: 'PENDING',
      downloads: 0,
      daysAgo: 1,
      sections: [
        {
          heading: 'Slide 1 - Bias-Variance Decomposition',
          body: 'Expected generalization error decomposes into irreducible noise, squared bias from model underfitting, and variance from sensitivity to training sample fluctuations.',
        },
        {
          heading: 'Slide 2 - Ridge (L2) vs Lasso (L1) Regularization',
          body: 'L2 shrinks correlated weights smoothly toward zero while L1 induces sparse feature selection at coordinate corners. Select lambda via stratified cross-validation.',
        },
      ],
    },
    {
      subjectCode: 'PH301',
      categorySlug: 'lab-manuals',
      title: 'Operational Amplifier Filter & Oscillator Lab Guide (Draft)',
      description:
        'Updated lab sheets for active Butterworth low-pass filters and Wien Bridge oscillators awaiting academic approval.',
      filename: 'PH301_OpAmp_Lab_Guide_Draft.pdf',
      uploaderId: faculty2Id,
      status: 'PENDING',
      downloads: 0,
      daysAgo: 0,
      sections: [
        {
          heading: 'Experiment 06: Second-Order Sallen-Key Low-Pass Filter',
          body: 'Design a 2 kHz cutoff unity-gain Butterworth filter using UA741/TL081 op-amp. Measure frequency response from 200 Hz to 20 kHz and confirm -40 dB/decade roll-off.',
        },
      ],
    },
  ];

  for (const seed of resourceSeeds) {
    const subj = subjectByCode[seed.subjectCode];
    const dept = db.departments.find((d) => d.id === subj.department_id)!;
    const sem = db.semesters.find((s) => s.id === subj.semester_id)!;
    const cat = db.resource_categories.find((c) => c.slug === seed.categorySlug)!;
    const uploader = db.users.find((u) => u.id === seed.uploaderId)!;

    const pdfBuffer = generateAcademicPdf({
      collegeName,
      department: dept.name,
      semester: sem.label,
      subjectCode: subj.code,
      subjectName: subj.name,
      category: cat.name,
      title: seed.title,
      author: uploader.full_name,
      sections: seed.sections,
    });

    const storedFilename = `seed_${seed.subjectCode.toLowerCase()}_${seed.categorySlug}_${nextId(db, 'files')}.pdf`;
    writeUploadFile(storedFilename, pdfBuffer);

    const resId = nextId(db, 'resources');
    const createdAt = isoDaysAgo(seed.daysAgo);
    const academicYear = deriveAcademicYear(createdAt);
    db.resources.push({
      id: resId,
      college_id: collegeId,
      title: seed.title,
      description: seed.description,
      department_id: subj.department_id,
      semester_id: subj.semester_id,
      subject_id: subj.id,
      category_id: cat.id,
      academic_year: academicYear,
      keywords: `${subj.code}, ${subj.name}, ${cat.name}`,
      original_filename: seed.filename,
      stored_filename: storedFilename,
      mime_type: 'application/pdf',
      file_size: pdfBuffer.length,
      uploaded_by: seed.uploaderId,
      status: seed.status,
      rejection_comment: null,
      download_count: seed.downloads,
      version: 1,
      created_at: createdAt,
      updated_at: createdAt,
    });

    db.resource_versions.push({
      id: nextId(db, 'resource_versions'),
      college_id: collegeId,
      resource_id: resId,
      version_number: 1,
      title: seed.title,
      description: seed.description,
      category_id: cat.id,
      academic_year: academicYear,
      keywords: `${subj.code}, ${subj.name}, ${cat.name}`,
      original_filename: seed.filename,
      stored_filename: storedFilename,
      mime_type: 'application/pdf',
      file_size: pdfBuffer.length,
      uploaded_by: seed.uploaderId,
      status: seed.status === 'APPROVED' ? 'APPROVED' : seed.status === 'REJECTED' ? 'REJECTED' : 'PENDING',
      reviewed_by: seed.status === 'APPROVED' ? seed.uploaderId : null,
      reviewed_at: seed.status === 'APPROVED' ? createdAt : null,
      rejection_reason: null,
      change_notes: 'Initial version upload',
      created_at: createdAt,
    });

    db.approval_history.push({
      id: nextId(db, 'approval_history'),
      college_id: collegeId,
      resource_id: resId,
      reviewer_id: seed.uploaderId,
      action: 'SUBMITTED',
      comment: 'Initial faculty submission.',
      created_at: createdAt,
    });

    if (seed.status === 'APPROVED') {
      db.approval_history.push({
        id: nextId(db, 'approval_history'),
        college_id: collegeId,
        resource_id: resId,
        reviewer_id: seed.uploaderId,
        action: 'APPROVED',
        comment: 'Verified syllabus alignment and document quality.',
        created_at: createdAt,
      });
    }
  }

  // 8. Seed Resource Requests
  const reqSeeds: Array<{
    subjectCode: string;
    categorySlug: string;
    title: string;
    description: string;
    status: RequestStatus;
    staffNote: string | null;
    daysAgo: number;
  }> = [
    {
      subjectCode: 'CS501',
      categorySlug: 'previous-year-question-papers',
      title: 'DBMS End-Semester Question Papers (2022-2025)',
      description:
        'Looking for the last three years of CS501 end-semester papers, especially SQL query optimization and B+ tree indexing questions.',
      status: 'PENDING',
      staffNote: null,
      daysAgo: 2,
    },
    {
      subjectCode: 'CS502',
      categorySlug: 'lab-manuals',
      title: 'Operating Systems POSIX Threads & IPC Lab Manual',
      description:
        'Need the updated Semester 5 lab sheet for pthreads synchronization, pipes, and shared memory experiments.',
      status: 'IN_PROGRESS',
      staffNote: 'Drafting revised Ubuntu 24.04 lab exercises; uploading this week.',
      daysAgo: 5,
    },
    {
      subjectCode: 'PH501',
      categorySlug: 'study-materials',
      title: 'Z-Transform Formula Sheet & Solved Numericals',
      description:
        'A concise reference sheet of Z-transform pairs, ROC properties, and inverse Z-transform partial fraction examples.',
      status: 'PENDING',
      staffNote: null,
      daysAgo: 3,
    },
  ];

  for (const r of reqSeeds) {
    const subj = subjectByCode[r.subjectCode];
    db.resource_requests.push({
      id: nextId(db, 'resource_requests'),
      college_id: collegeId,
      student_id: student1Id,
      department_id: subj.department_id,
      semester_id: subj.semester_id,
      subject_id: subj.id,
      category_id: catBySlug[r.categorySlug],
      title: r.title,
      description: r.description,
      status: r.status,
      staff_note: r.staffNote,
      created_at: isoDaysAgo(r.daysAgo),
      updated_at: isoDaysAgo(r.daysAgo),
    });
  }

  return db;
}

function ensureProgrammesAndMigrateLegacy(db: DatabaseState): boolean {
  let changed = false;
  if (db.colleges.length === 0) return false;
  const cid = db.colleges[0].id;

  // 1. Backfill new programme fields on any existing department rows
  for (const d of db.departments) {
    if (!d.level) {
      d.level = d.name.startsWith('M.') ? 'PG' : 'UG';
      changed = true;
    }
    if (!d.duration_years) {
      d.duration_years = d.level === 'PG' ? 2 : 4;
      changed = true;
    }
    if (!d.total_semesters) {
      const existingCount = db.semesters.filter((s) => s.college_id === cid && s.department_id === d.id).length;
      d.total_semesters = existingCount > 0 ? existingCount : d.duration_years * 2;
      changed = true;
    }
    if (d.is_active === undefined) {
      d.is_active = true;
      changed = true;
    }
  }

  // 2. Ensure all 14 official programmes exist (idempotent, never creating duplicates)
  const officialByCode = new Map<string, Department>();
  for (const spec of OFFICIAL_PROGRAMMES) {
    let prog = db.departments.find(
      (d) =>
        d.college_id === cid &&
        (d.code.toUpperCase() === spec.code.toUpperCase() ||
          d.name.trim().toLowerCase() === spec.name.trim().toLowerCase())
    );
    if (!prog) {
      prog = {
        id: nextId(db, 'departments'),
        college_id: cid,
        code: spec.code,
        name: spec.name,
        level: spec.level,
        duration_years: spec.duration_years,
        total_semesters: spec.total_semesters,
        is_active: true,
        description: spec.description,
        created_at: new Date().toISOString(),
      };
      db.departments.push(prog);
      changed = true;
    }
    officialByCode.set(spec.code, prog);

    // Ensure semesters 1..total_semesters exist for each newly seeded official programme
    const existingSems = db.semesters.filter((s) => s.college_id === cid && s.department_id === prog!.id);
    if (existingSems.length === 0) {
      for (let num = 1; num <= prog.total_semesters; num++) {
        db.semesters.push({
          id: nextId(db, 'semesters'),
          college_id: cid,
          department_id: prog.id,
          number: num,
          label: `Semester ${num}`,
          created_at: new Date().toISOString(),
        });
      }
      changed = true;
    }
  }

  // 3. Safely remap legacy sample departments (CSE, ECE, IT, ME) onto official programmes while preserving all records
  const legacyDeptIdsToRemove = new Set<number>();
  for (const legacyCode of Object.keys(LEGACY_DEPT_MAP)) {
    const legacyDept = db.departments.find(
      (d) => d.college_id === cid && d.code.toUpperCase() === legacyCode
    );
    if (!legacyDept) continue;
    const targetProg = officialByCode.get(LEGACY_DEPT_MAP[legacyCode]);
    if (!targetProg || targetProg.id === legacyDept.id) continue;

    // Build oldSemesterId -> newSemesterId mapping by semester number
    const oldSems = db.semesters.filter((s) => s.college_id === cid && s.department_id === legacyDept.id);
    const targetSems = db.semesters.filter((s) => s.college_id === cid && s.department_id === targetProg.id);
    const semIdMap = new Map<number, number>();
    for (const os of oldSems) {
      const match =
        targetSems.find((ts) => ts.number === os.number) ??
        targetSems[targetSems.length - 1];
      if (match) semIdMap.set(os.id, match.id);
    }

    for (const u of db.users) {
      if (u.college_id === cid && u.department_id === legacyDept.id) {
        u.department_id = targetProg.id;
        if (u.semester_id && semIdMap.has(u.semester_id)) {
          u.semester_id = semIdMap.get(u.semester_id)!;
        }
        changed = true;
      }
    }

    for (const sub of db.subjects) {
      if (sub.college_id === cid && sub.department_id === legacyDept.id) {
        sub.department_id = targetProg.id;
        if (semIdMap.has(sub.semester_id)) {
          sub.semester_id = semIdMap.get(sub.semester_id)!;
        }
        changed = true;
      }
    }

    for (const res of db.resources) {
      if (res.college_id === cid && res.department_id === legacyDept.id) {
        res.department_id = targetProg.id;
        if (semIdMap.has(res.semester_id)) {
          res.semester_id = semIdMap.get(res.semester_id)!;
        }
        changed = true;
      }
    }

    for (const req of db.resource_requests) {
      if (req.college_id === cid && req.department_id === legacyDept.id) {
        req.department_id = targetProg.id;
        if (semIdMap.has(req.semester_id)) {
          req.semester_id = semIdMap.get(req.semester_id)!;
        }
        changed = true;
      }
    }

    legacyDeptIdsToRemove.add(legacyDept.id);
  }

  if (legacyDeptIdsToRemove.size > 0) {
    db.semesters = db.semesters.filter(
      (s) => !(s.college_id === cid && legacyDeptIdsToRemove.has(s.department_id))
    );
    db.departments = db.departments.filter(
      (d) => !(d.college_id === cid && legacyDeptIdsToRemove.has(d.id))
    );
    changed = true;
  }

  // 4. Normalize existing student register numbers and migrate faculty_department_assignments table safely
  const validDeptIds = new Set(db.departments.filter((d) => d.college_id === cid).map((d) => d.id));
  const tableJustInitialised = !Array.isArray(db.faculty_department_assignments);
  if (tableJustInitialised) {
    db.faculty_department_assignments = [];
    changed = true;
  }

  // Enforce unique (faculty_id, department_id) and valid department/faculty references
  const seenPairs = new Set<string>();
  const validFacultyIds = new Set(db.users.filter((u) => u.college_id === cid && u.role === 'FACULTY').map((u) => u.id));
  const cleanedAssignments: StoredFacultyDepartmentAssignment[] = [];
  for (const row of db.faculty_department_assignments) {
    if (row.college_id === cid && (!validFacultyIds.has(row.faculty_id) || !validDeptIds.has(row.department_id))) {
      changed = true;
      continue;
    }
    const key = `${row.college_id}:${row.faculty_id}:${row.department_id}`;
    if (seenPairs.has(key)) {
      changed = true;
      continue;
    }
    seenPairs.add(key);
    cleanedAssignments.push(row);
  }
  if (cleanedAssignments.length !== db.faculty_department_assignments.length) {
    db.faculty_department_assignments = cleanedAssignments;
    changed = true;
  }

  for (const u of db.users) {
    if (u.college_id === cid && u.role === 'FACULTY') {
      // One-time safe migration: preserve existing faculty department permissions into faculty_department_assignments
      const hasExistingRows = db.faculty_department_assignments.some(
        (a) => a.college_id === cid && a.faculty_id === u.id
      );
      if (tableJustInitialised || (!hasExistingRows && ((Array.isArray(u.authorised_department_ids) && u.authorised_department_ids.length > 0) || u.department_id !== null))) {
        const derived = new Set<number>();
        if (Array.isArray(u.authorised_department_ids)) {
          for (const id of u.authorised_department_ids) {
            if (validDeptIds.has(id)) derived.add(id);
          }
        }
        if (u.department_id !== null && validDeptIds.has(u.department_id)) {
          derived.add(u.department_id);
        }
        for (const r of db.resources) {
          if (r.college_id === cid && r.uploaded_by === u.id && validDeptIds.has(r.department_id)) {
            derived.add(r.department_id);
          }
        }
        for (const deptId of derived) {
          const key = `${cid}:${u.id}:${deptId}`;
          if (!seenPairs.has(key)) {
            seenPairs.add(key);
            const ts = u.created_at || new Date().toISOString();
            db.faculty_department_assignments.push({
              assignment_id: nextId(db, 'faculty_department_assignments'),
              college_id: cid,
              faculty_id: u.id,
              department_id: deptId,
              approval_status: 'APPROVED',
              approved_by: null,
              approved_at: ts,
              created_at: ts,
            });
            changed = true;
          }
        }
      }

      // Keep legacy fields synchronized strictly with APPROVED faculty_department_assignments
      const approvedDeptIds = db.faculty_department_assignments
        .filter((a) => a.college_id === cid && a.faculty_id === u.id && a.approval_status === 'APPROVED')
        .map((a) => a.department_id);
      const prevAuth = Array.isArray(u.authorised_department_ids) ? u.authorised_department_ids : [];
      if (
        prevAuth.length !== approvedDeptIds.length ||
        prevAuth.some((id, idx) => id !== approvedDeptIds[idx])
      ) {
        u.authorised_department_ids = approvedDeptIds;
        changed = true;
      }
      const nextPrimary =
        u.department_id !== null && approvedDeptIds.includes(u.department_id)
          ? u.department_id
          : approvedDeptIds[0] ?? null;
      if (u.department_id !== nextPrimary) {
        u.department_id = nextPrimary;
        changed = true;
      }
    }
  }

  // 5. Deterministic subject-to-department consistency check on existing resources (never guess unknown departments)
  for (const r of db.resources) {
    if (r.college_id !== cid) continue;
    const subj = db.subjects.find((s) => s.id === r.subject_id && s.college_id === cid);
    if (subj && validDeptIds.has(subj.department_id) && r.department_id !== subj.department_id) {
      r.department_id = subj.department_id;
      r.semester_id = subj.semester_id;
      changed = true;
    }
  }

  return changed;
}

function migratePersistedCollegeDefaults(db: DatabaseState): boolean {
  let changed = false;

  // 1. Upgrade primary college tenant name/code/domain while preserving ID and all relational records
  if (db.colleges.length > 0) {
    const primary = db.colleges[0];
    if (primary.name !== 'SARADHA GANGADHARAN COLLEGE') {
      primary.name = 'SARADHA GANGADHARAN COLLEGE';
      changed = true;
    }
    if (primary.code === 'SXIT') {
      primary.code = 'SGC';
      changed = true;
    }
    if (primary.domain !== 'sgcpdy.com') {
      primary.domain = 'sgcpdy.com';
      changed = true;
    }
  }

  // 2. Safely update legacy sample @sxit.edu contributor accounts to comply with role email domains
  const existingEmails = new Set(db.users.map((u) => u.email.toLowerCase()));
  for (const user of db.users) {
    const lowerEmail = user.email.toLowerCase();
    if (lowerEmail.endsWith('@sxit.edu')) {
      const localPart = lowerEmail.slice(0, lowerEmail.indexOf('@'));
      if (user.role === 'FACULTY') {
        const nextEmail = `${localPart}@sgcpdy.com`;
        if (!existingEmails.has(nextEmail)) {
          existingEmails.delete(lowerEmail);
          user.email = nextEmail;
          existingEmails.add(nextEmail);
          changed = true;
        }
      } else if (user.role === 'STUDENT') {
        const nextEmail = `${localPart}@gmail.com`;
        if (!existingEmails.has(nextEmail)) {
          existingEmails.delete(lowerEmail);
          user.email = nextEmail;
          existingEmails.add(nextEmail);
          changed = true;
        }
      }
    }
    if (
      user.role === 'STUDENT' &&
      user.email === 'rohan.nair@gmail.com' &&
      (user.enrollment_no === 'SGC24CS042' || user.enrollment_no === '24CS0645')
    ) {
      user.enrollment_no = '24CS0042';
      changed = true;
    }
    if (user.enrollment_no && user.enrollment_no.startsWith('SXIT')) {
      user.enrollment_no = user.enrollment_no.replace(/^SXIT/, '');
      changed = true;
    }
  }

  // 3. Migrate to the 14 official programmes preserving all existing resources and records
  if (ensureProgrammesAndMigrateLegacy(db)) {
    changed = true;
  }

  // 4. Safe migrations for final enhancements (email verification, versioning, search metadata, notifications, backups, audit logs, revoked sessions)
  if (migrateFinalEnhancements(db)) {
    changed = true;
  }

  return changed;
}

function migrateFinalEnhancements(db: DatabaseState): boolean {
  let changed = false;

  if (!Array.isArray(db.resource_versions)) {
    db.resource_versions = [];
    changed = true;
  }
  if (!Array.isArray(db.email_verification_tokens)) {
    db.email_verification_tokens = [];
    changed = true;
  }
  if (!Array.isArray(db.password_reset_tokens)) {
    db.password_reset_tokens = [];
    changed = true;
  }
  if (!Array.isArray(db.notifications)) {
    db.notifications = [];
    changed = true;
  }
  if (!Array.isArray(db.backup_records)) {
    db.backup_records = [];
    changed = true;
  }
  if (!Array.isArray(db.audit_logs)) {
    db.audit_logs = [];
    changed = true;
  }
  if (!Array.isArray(db.revoked_sessions)) {
    db.revoked_sessions = [];
    changed = true;
  }

  // Prune expired revoked session entries to keep DB tidy
  const nowMs = Date.now();
  const activeRevoked = db.revoked_sessions.filter((r) => r.exp > nowMs);
  if (activeRevoked.length !== db.revoked_sessions.length) {
    db.revoked_sessions = activeRevoked;
    changed = true;
  }

  // Preserve all pre-existing user accounts safely as verified so existing users are never locked out
  for (const user of db.users) {
    if (typeof (user as Partial<StoredUser>).email_verified !== 'boolean') {
      user.email_verified = true;
      user.email_verified_at = user.created_at || new Date().toISOString();
      changed = true;
    }
    if ((user as Partial<StoredUser>).email_verified_at === undefined) {
      user.email_verified_at = user.email_verified ? user.created_at || new Date().toISOString() : null;
      changed = true;
    }
  }

  // Backfill academic_year, keywords, and Version 1 history for all existing resources
  for (const res of db.resources) {
    if (!res.academic_year) {
      res.academic_year = deriveAcademicYear(res.created_at);
      changed = true;
    }
    if (typeof res.keywords !== 'string') {
      const subj = db.subjects.find((s) => s.id === res.subject_id);
      const cat = db.resource_categories.find((c) => c.id === res.category_id);
      res.keywords = [subj?.code, subj?.name, cat?.name].filter(Boolean).join(', ');
      changed = true;
    }
    const hasVersionRow = db.resource_versions.some((v) => v.resource_id === res.id);
    if (!hasVersionRow) {
      db.resource_versions.push({
        id: nextId(db, 'resource_versions'),
        college_id: res.college_id,
        resource_id: res.id,
        version_number: res.version || 1,
        title: res.title,
        description: res.description,
        category_id: res.category_id,
        academic_year: res.academic_year,
        keywords: res.keywords,
        original_filename: res.original_filename,
        stored_filename: res.stored_filename,
        mime_type: res.mime_type,
        file_size: res.file_size,
        uploaded_by: res.uploaded_by,
        status:
          res.status === 'APPROVED'
            ? 'APPROVED'
            : res.status === 'REJECTED'
            ? 'REJECTED'
            : 'PENDING',
        reviewed_by: res.status === 'APPROVED' || res.status === 'REJECTED' ? res.uploaded_by : null,
        reviewed_at: res.status === 'APPROVED' || res.status === 'REJECTED' ? res.updated_at : null,
        rejection_reason: res.rejection_comment ?? null,
        change_notes: 'Initial published version',
        created_at: res.created_at,
      });
      changed = true;
    }
  }

  return changed;
}

export function getDb(): DatabaseState {
  if (state) {
    return state;
  }
  ensureUploadsDir();
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      state = JSON.parse(raw) as DatabaseState;
      if (migratePersistedCollegeDefaults(state)) {
        saveDb();
      }
      return state;
    } catch {
      // Rebuild seed if corrupted
    }
  }
  state = buildSeedState();
  saveDb();
  return state;
}

export function reloadDbFromDisk(): DatabaseState {
  state = null;
  return getDb();
}

export function saveDb(): void {
  if (!state) return;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function allocateId(table: string): number {
  const db = getDb();
  return nextId(db, table);
}
