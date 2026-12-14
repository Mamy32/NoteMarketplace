import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../App';
import { checkFile, emptyNoteForm, validateNoteForm } from '../lib/sellValidation';
import { me, mockApi, note, page, unauthenticated } from './mockApi';

const go = (hash: string) => {
  window.location.hash = hash;
  return render(<App />);
};

const dashboard = {
  fullName: 'Nadia Pramesti',
  enrollments: [{ id: 'c1', code: 'COMP6799', name: 'Database Technology' }],
  recommendedNotes: [note()],
  recommendedResources: [],
  recentlyViewed: [],
  favorites: [],
  downloads: [],
  purchases: [],
  subscription: { active: false, currentPeriodEnd: null },
  notifications: [],
  unreadNotifications: 0,
};

describe('authentication guard', () => {
  it('sends logged-out visitors of the marketplace to the login page', async () => {
    mockApi({ 'GET /auth/me': () => unauthenticated });
    go('#/explore');
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#/login?next=%2Fexplore');
  });

  it('shows the verify-email screen to unverified users', async () => {
    mockApi({ 'GET /auth/me': { data: me({ emailVerified: false }) } });
    go('#/explore');
    expect(await screen.findByRole('heading', { name: 'Verify your email' })).toBeInTheDocument();
  });

  it('hides admin pages from students', async () => {
    mockApi({ 'GET /auth/me': { data: me() } });
    go('#/admin');
    expect(await screen.findByRole('heading', { name: "We couldn't find that page" })).toBeInTheDocument();
  });
});

describe('login', () => {
  it('shows the server error for wrong credentials', async () => {
    mockApi({
      'GET /auth/me': () => unauthenticated,
      'POST /auth/login': () => ({ status: 401, body: { error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } } }),
    });
    go('#/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/Email/), 'nadia@example.test');
    await user.type(screen.getByLabelText(/Password/), 'wrong-password-1');
    await user.click(screen.getByRole('button', { name: /Log in/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
  });

  it('logs in and lands on the personal dashboard built from API data', async () => {
    let loggedIn = false;
    const { calls } = mockApi({
      'GET /auth/me': () => (loggedIn ? { body: { data: me() } } : unauthenticated),
      'POST /auth/login': () => ((loggedIn = true), { body: { data: me() } }),
      'GET /dashboard/student': { data: dashboard },
    });
    go('#/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/Email/), 'nadia@example.test');
    await user.type(screen.getByLabelText(/Password/), 'CorrectHorse42');
    await user.click(screen.getByRole('button', { name: /Log in/ }));
    expect(await screen.findByRole('heading', { name: 'Hi Nadia' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Database Technology — SQL Joins' })).toBeInTheDocument();
    const login = calls.find((c) => c.path === '/auth/login')!;
    expect(login.body).toEqual({ email: 'nadia@example.test', password: 'CorrectHorse42' });
  });
});

describe('registration form', () => {
  it('validates on the client before calling the API', async () => {
    const { calls } = mockApi({
      'GET /auth/me': () => unauthenticated,
      'GET /universities': { data: [{ id: 'uni', name: 'BINUS University', slug: 'binus', shortName: 'BINUS', faculties: [{ id: 'f', name: 'School of Computer Science', slug: 'socs' }] }] },
    });
    go('#/register');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/Full name/), 'Nadia Pramesti');
    await user.type(screen.getByLabelText(/^Email/), 'nadia@example.test');
    await user.selectOptions(screen.getByLabelText(/University/), 'uni');
    await user.selectOptions(screen.getByLabelText(/Faculty/), 'f');
    await user.type(screen.getByLabelText(/Major/), 'Computer Science');
    await user.type(screen.getByLabelText(/^Password/), 'CorrectHorse42');
    await user.type(screen.getByLabelText(/Confirm password/), 'Different42xx');
    await user.click(screen.getByRole('button', { name: /Create account/ }));
    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/auth/register')).toBe(false);
  });
});

describe('marketplace', () => {
  it('renders real notes from the API with their price labels', async () => {
    mockApi({
      'GET /auth/me': { data: me() },
      'GET /categories': { data: [] },
      'GET /universities': { data: [] },
      'GET /courses': page([]),
      'GET /notes': page([note(), note({ id: 'n2', title: 'Calculus Limits Summary', accessType: 'PREMIUM', price: 20000 })]),
    });
    go('#/explore');
    expect(await screen.findByRole('link', { name: 'Calculus Limits Summary' })).toBeInTheDocument();
    expect(screen.getByText('2 notes')).toBeInTheDocument();
    expect(screen.getByText(/Rp20\.000/)).toBeInTheDocument();
    expect(screen.getByText('FREE')).toBeInTheDocument();
  });

  it('shows an honest empty state when nothing is published', async () => {
    mockApi({ 'GET /auth/me': { data: me() }, 'GET /categories': { data: [] }, 'GET /universities': { data: [] }, 'GET /courses': page([]), 'GET /notes': page([]) });
    go('#/explore');
    expect(await screen.findByRole('heading', { name: 'No notes have been published yet' })).toBeInTheDocument();
  });

  it('shows an error state with retry when the API fails', async () => {
    let fail = true;
    mockApi({
      'GET /auth/me': { data: me() },
      'GET /categories': { data: [] },
      'GET /universities': { data: [] },
      'GET /courses': page([]),
      'GET /notes': () => (fail ? { status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side.' } } } : { body: page([note()]) }),
    });
    go('#/explore');
    expect(await screen.findByText('Something went wrong on our side.')).toBeInTheDocument();
    fail = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('link', { name: 'Database Technology — SQL Joins' })).toBeInTheDocument());
  });
});

describe('upload', () => {
  it('asks students to become contributors before uploading', async () => {
    mockApi({ 'GET /auth/me': { data: me() } });
    go('#/upload');
    expect(await screen.findByRole('heading', { name: 'Share your own notes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Become a contributor' })).toBeDisabled();
  });

  it('validates files and fields on the client (the server checks again)', () => {
    expect(checkFile({ name: 'notes.pdf', type: 'application/pdf', size: 1000 })).toBeNull();
    expect(checkFile({ name: 'virus.exe', type: 'application/x-msdownload', size: 1000 })).toMatch(/Only PDF, DOCX and PPTX/);
    expect(checkFile({ name: 'notes.pdf', type: 'application/pdf', size: 26 * 1024 * 1024 })).toMatch(/limit is 25 MB/);
    const errors = validateNoteForm({ ...emptyNoteForm(), title: 'short', accessType: 'PREMIUM', price: '5000' });
    expect(Object.keys(errors).sort()).toEqual(['courseId', 'description', 'price', 'semester', 'subjectId', 'title']);
  });
});
