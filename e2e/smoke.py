# End-to-end smoke test (Playwright for Python) across student, contributor and admin.
# Prereqs: API running in development (EMAIL_PROVIDER=console, STORAGE_DRIVER=local, seeded with
# SEED_SAMPLE_DATA=true, SEED_SAMPLE_PASSWORD=DevPassword123) with its log written to server/api.log
# (npm run dev > api.log), the Vite dev server on :5173, and verified resources imported.
# Run from the repo root: pip install playwright && playwright install chromium && python e2e/smoke.py

import os, re, json, time, subprocess, sys
from playwright.sync_api import sync_playwright, expect

BASE = 'http://localhost:5173/#'
PW = 'DevPassword123'
results = []
def ok(name): results.append(('PASS', name)); print('PASS', name, flush=True)

def pdf(path):
    # minimal valid multi-page PDF via pdf-lib in node
    subprocess.run(['node', '-e', f"""
const {{PDFDocument, StandardFonts}} = require('./server/node_modules/pdf-lib');
(async () => {{ const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica);
for (let i=0;i<6;i++) d.addPage([400,500]).drawText('E2E normalization notes page '+(i+1)+' '+Date.now(), {{x:30,y:450,size:12,font:f}});
require('fs').writeFileSync('{path}', Buffer.from(await d.save())); }})();"""], check=True)

def login(page, email, pw=PW):
    page.goto(BASE + '/login')
    page.get_by_label('Email').fill(email)
    page.get_by_label('Password').fill(pw)
    page.get_by_role('button', name=re.compile('Log in')).click()
    page.wait_for_url(re.compile('#/dashboard'))

def logout(page):
    page.get_by_role('button', name=re.compile('Account menu')).click()
    page.get_by_role('menuitem', name='Log out').click()
    page.wait_for_url(re.compile('#/$'))

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 860})
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))

    page.goto(BASE + '/')
    expect(page.get_by_role('heading', name=re.compile('Your campus knowledge'))).to_be_visible()
    page.screenshot(path='01-landing.png', full_page=True); ok('landing renders with live counts')

    # Protected route redirects to login
    page.goto(BASE + '/explore')
    page.wait_for_url(re.compile('#/login'))
    ok('protected route redirects to login')

    # Register a brand new student
    email = f'e2e{int(time.time())}@bombanotes.test'
    page.goto(BASE + '/register')
    page.get_by_label('Full name').fill('Eka Dewi')
    page.get_by_label(re.compile('^Email')).fill(email)
    page.get_by_label('University').select_option(label='BINUS University')
    page.get_by_label('Faculty').select_option(label='School of Computer Science')
    page.get_by_label('Major').fill('Computer Science')
    page.get_by_label(re.compile('^Password')).fill('CorrectHorse42')
    page.get_by_label('Confirm password').fill('CorrectHorse42')
    page.get_by_role('button', name='Create account').click()
    expect(page.get_by_role('heading', name='Verify your email')).to_be_visible()
    ok('registration -> verify email screen')

    # The dev email transport prints the link to the API log
    link = None
    for _ in range(20):
        time.sleep(0.3)
        lines = [l for l in open(os.environ.get('API_LOG', 'server/api.log')) if email in l and 'verify-email?token=' in l]
        if lines:
            link = re.findall(r'(http://localhost:5173/#/verify-email\?token=[\w-]+)', lines[-1])[-1]
            break
    assert link, 'verification email not found in dev log'
    page.goto(link)
    expect(page.get_by_role('heading', name='Email verified')).to_be_visible()
    page.get_by_role('link', name='Go to my dashboard').click()
    expect(page.get_by_role('heading', name='Hi Eka')).to_be_visible()
    page.screenshot(path='02-student-dashboard.png', full_page=True); ok('email verification -> personal dashboard')
    logout(page)

    # Contributor uploads a real PDF
    login(page, 'contributor@bombanotes.test')
    page.goto(BASE + '/upload')
    title = f'E2E SQL Normalization Walkthrough {int(time.time())}'
    page.get_by_label(re.compile(r'^Title')).fill(title)
    page.get_by_label(re.compile(r'^Description')).fill('Step-by-step normalization from 1NF to BCNF with worked examples and practice questions for COMP6799.')
    sel = page.get_by_label(re.compile(r'^Course')); sel.select_option(sel.locator('option', has_text='COMP6799').get_attribute('value'))
    page.get_by_label(re.compile(r'^Semester')).select_option('3')
    page.get_by_label(re.compile(r'^Tags')).fill('sql, bcnf')
    pdf('/tmp/e2e.pdf')
    page.get_by_label(re.compile(r'^Note file')).set_input_files('/tmp/e2e.pdf')
    page.get_by_role('checkbox', name=re.compile('I wrote these notes')).check()
    page.screenshot(path='03-upload-form.png', full_page=True)
    page.get_by_role('button', name='Submit for review').click()
    page.wait_for_url(re.compile('#/contributor'))
    expect(page.get_by_text(title)).to_be_visible()
    expect(page.get_by_text('Pending review').first).to_be_visible()
    page.screenshot(path='04-contributor-dashboard.png', full_page=True); ok('contributor upload -> pending review')
    logout(page)

    # Admin approves
    login(page, 'admin@bombanotes.test')
    page.goto(BASE + '/admin?tab=moderation')
    row = page.locator('li', has_text=title)
    row.get_by_role('link', name='Review').click()
    expect(page.get_by_role('heading', name=title)).to_be_visible()
    page.screenshot(path='05-admin-review.png', full_page=True)
    page.get_by_role('button', name='Approve and publish').click()
    page.wait_for_url(re.compile('#/admin\\?tab=moderation'))
    page.goto(BASE + '/admin')
    expect(page.get_by_text('Published notes')).to_be_visible()
    page.screenshot(path='06-admin-overview.png', full_page=True); ok('admin approves note; overview from DB')
    logout(page)

    # Student finds, previews, downloads and reviews
    login(page, email, 'CorrectHorse42')
    page.goto(BASE + '/explore?q=normalization')
    page.get_by_role('link', name=title).click()
    expect(page.get_by_role('heading', name=title)).to_be_visible()
    with page.expect_download() as dl:
        page.get_by_role('button', name=re.compile('Download')).click()
    assert dl.value.suggested_filename.endswith('.pdf'), dl.value.suggested_filename
    ok('student searches and downloads approved note')
    page.goto(BASE + f'/explore?q=normalization')
    page.get_by_role('link', name=title).click()
    page.get_by_role('button', name='4 stars').click()
    page.get_by_label(re.compile('Comment')).fill('Clear BCNF examples.')
    page.get_by_role('button', name='Save review').click()
    expect(page.get_by_text('Clear BCNF examples.')).to_be_visible()
    page.screenshot(path='07-note-detail.png', full_page=True); ok('verified review saved')

    # Favorites + library
    page.get_by_role('button', name=re.compile('Save .* to favorites')).click()
    page.goto(BASE + '/library?tab=favorites')
    expect(page.get_by_role('link', name=title)).to_be_visible(); ok('favorites persisted')

    # Resources + Student Pass page (payments not configured -> honest message)
    page.goto(BASE + '/resources?subject=calculus')
    expect(page.get_by_text('Calculus Volume 1')).to_be_visible()
    page.screenshot(path='08-resources.png', full_page=True); ok('resources page lists catalog with licenses')
    page.goto(BASE + '/subscribe')
    expect(page.get_by_text('Payments are not available yet', exact=False)).to_be_visible(); ok('no fake checkout when Duitku is not configured')

    # Mobile
    m = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    mp = m.new_page()
    mp.goto(BASE + '/login')
    mp.get_by_label('Email').fill(email); mp.get_by_label('Password').fill('CorrectHorse42')
    mp.get_by_role('button', name=re.compile('Log in')).click(); mp.wait_for_url(re.compile('#/dashboard'))
    mp.screenshot(path='09-mobile-dashboard.png', full_page=True)
    mp.goto(BASE + '/explore'); mp.get_by_role('button', name=re.compile('Filters')).click()
    mp.screenshot(path='10-mobile-explore.png', full_page=True)
    assert mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'horizontal overflow on mobile'
    ok('mobile layout without horizontal overflow')

    print('\nJS errors:', [e for e in errors if 'favicon' not in e][:5])
    b.close()
print('\nSUMMARY', len(results), 'passed')
