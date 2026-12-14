/**
 * Reference data that is true in every environment (dev AND production).
 * BINUS course codes come from the existing prototype, which checked them against curriculum.binus.ac.id.
 * Faculty names should be reviewed by an admin; they can be edited in the admin dashboard.
 */
export const UNIVERSITY = { name: 'BINUS University', slug: 'binus-university', shortName: 'BINUS', website: 'https://binus.ac.id' };

export const FACULTIES = [
  { name: 'School of Computer Science', slug: 'school-of-computer-science' },
  { name: 'School of Information Systems', slug: 'school-of-information-systems' },
];

export const CATEGORIES: { name: string; slug: string; sortOrder: number; description: string; subjects: { name: string; slug: string }[] }[] = [
  {
    name: 'Computer Science',
    slug: 'computer-science',
    sortOrder: 1,
    description: 'Programming, systems, data and intelligent software.',
    subjects: [
      { name: 'Introduction to Programming', slug: 'introduction-to-programming' },
      { name: 'Python Programming', slug: 'python-programming' },
      { name: 'Java Programming', slug: 'java-programming' },
      { name: 'Data Structures and Algorithms', slug: 'data-structures-and-algorithms' },
      { name: 'Object-Oriented Programming', slug: 'object-oriented-programming' },
      { name: 'Database Systems', slug: 'database-systems' },
      { name: 'Software Engineering', slug: 'software-engineering' },
      { name: 'Web Development', slug: 'web-development' },
      { name: 'Artificial Intelligence', slug: 'artificial-intelligence' },
      { name: 'Machine Learning', slug: 'machine-learning' },
      { name: 'Computer Networks', slug: 'computer-networks' },
      { name: 'Operating Systems', slug: 'operating-systems' },
      { name: 'Cybersecurity', slug: 'cybersecurity' },
      { name: 'Human-Computer Interaction', slug: 'human-computer-interaction' },
    ],
  },
  {
    name: 'Mathematics',
    slug: 'mathematics',
    sortOrder: 2,
    description: 'Calculus, algebra, statistics and the maths behind computing.',
    subjects: [
      { name: 'Calculus', slug: 'calculus' },
      { name: 'Linear Algebra', slug: 'linear-algebra' },
      { name: 'Statistics', slug: 'statistics' },
      { name: 'Probability', slug: 'probability' },
      { name: 'Discrete Mathematics', slug: 'discrete-mathematics' },
    ],
  },
  {
    name: 'Business',
    slug: 'business',
    sortOrder: 3,
    description: 'Starting, running and growing organisations.',
    subjects: [
      { name: 'Entrepreneurship', slug: 'entrepreneurship' },
      { name: 'Marketing', slug: 'marketing' },
      { name: 'Accounting', slug: 'accounting' },
      { name: 'Business Management', slug: 'business-management' },
      { name: 'Economics', slug: 'economics' },
    ],
  },
];

export const COURSES: { code: string; name: string; semester: number; faculty: string | null; subjects: string[] }[] = [
  { code: 'COMP6047', name: 'Algorithm and Programming', semester: 1, faculty: 'school-of-computer-science', subjects: ['introduction-to-programming'] },
  { code: 'COMP6048', name: 'Data Structures', semester: 2, faculty: 'school-of-computer-science', subjects: ['data-structures-and-algorithms'] },
  { code: 'COMP6065', name: 'Artificial Intelligence', semester: 3, faculty: 'school-of-computer-science', subjects: ['artificial-intelligence'] },
  { code: 'COMP6100', name: 'Software Engineering', semester: 4, faculty: 'school-of-computer-science', subjects: ['software-engineering'] },
  { code: 'COMP6577', name: 'Machine Learning', semester: 4, faculty: 'school-of-computer-science', subjects: ['machine-learning'] },
  { code: 'COMP6799', name: 'Database Technology', semester: 3, faculty: 'school-of-computer-science', subjects: ['database-systems'] },
  { code: 'COMP6800', name: 'Human and Computer Interaction', semester: 2, faculty: 'school-of-computer-science', subjects: ['human-computer-interaction'] },
  { code: 'COMP6820', name: 'Object Oriented Programming', semester: 4, faculty: 'school-of-computer-science', subjects: ['object-oriented-programming', 'java-programming'] },
  { code: 'COMP6821', name: 'Web Programming', semester: 5, faculty: 'school-of-computer-science', subjects: ['web-development'] },
  { code: 'COMP8129', name: 'User Experience', semester: 5, faculty: 'school-of-computer-science', subjects: ['human-computer-interaction'] },
  { code: 'CPEN6247', name: 'Computer Networks', semester: 3, faculty: 'school-of-computer-science', subjects: ['computer-networks'] },
  { code: 'MATH6025', name: 'Discrete Mathematics', semester: 1, faculty: 'school-of-computer-science', subjects: ['discrete-mathematics'] },
  { code: 'MATH6030', name: 'Linear Algebra', semester: 1, faculty: 'school-of-computer-science', subjects: ['linear-algebra'] },
  { code: 'MATH6031', name: 'Calculus', semester: 2, faculty: 'school-of-computer-science', subjects: ['calculus'] },
  { code: 'STAT6171', name: 'Basic Statistics', semester: 1, faculty: 'school-of-computer-science', subjects: ['statistics', 'probability'] },
  { code: 'ISYS6944', name: 'Enterprise Resource Planning Systems', semester: 5, faculty: 'school-of-information-systems', subjects: ['business-management'] },
  { code: 'ENTR6486', name: 'Entrepreneurship Hatchery', semester: 3, faculty: null, subjects: ['entrepreneurship'] },
];
