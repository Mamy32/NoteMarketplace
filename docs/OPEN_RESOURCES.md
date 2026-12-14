# Open educational resources

BombaNotes shows openly available material next to student notes. It **links to the original publisher**; it does not copy or re-host any of it.

## How a resource gets published

1. It is listed in `server/data/resources.json` with title, authors, provider, subject, optional BINUS course, type, license and license URL.
2. `npm run resources:import` requests every URL (HEAD, then GET). Only URLs answering 2xx/3xx become `VERIFIED` and visible. Others are stored as `BROKEN` / `UNVERIFIED` and hidden.
3. Attribution is generated per resource (title, authors, provider, license, original URL) and shown on every card.
4. `redistributionAllowed` is `true` only for licenses that permit commercial redistribution (CC BY, CC BY-SA). BombaNotes charges for premium content, so NonCommercial (NC) material is always link-only.
5. `npm run resources:recheck` re-checks live links; schedule it weekly.

## Research notes (7 Dec 2026)

Each entry was found on the provider's own site, and its license was read from the provider (OpenStax book prefaces, the CS50 license page, MIT OCW course citations, the Systems Approach repository).

Important correction to a common assumption: **most OpenStax books are now CC BY-NC-SA 4.0**, not CC BY. Of the books used here, only *Introduction to Python Programming* and *Introductory Statistics 2e* are CC BY 4.0. *Calculus Volume 1*, *Principles of Accounting Vol. 1*, *Principles of Marketing*, *Principles of Management*, *Entrepreneurship* and *Principles of Economics 3e* are CC BY-NC-SA 4.0.

The research sandbox could not reach these sites directly, so URL liveness is confirmed by the importer when you run it on the server; nothing is shown until that check passes.

## Catalog (21 resources)

| Title | Authors | Subject | BINUS course | License | URL |
| --- | --- | --- | --- | --- | --- |
| CS50x: Introduction to Computer Science | David J. Malan, Harvard University | introduction-to-programming | COMP6047 | CC BY-NC-SA 4.0 | [link](https://cs50.harvard.edu/x/) |
| 6.0001 Introduction to Computer Science and Programming in Python (Fall 2016) | Ana Bell, Eric Grimson, John Guttag (MIT) | introduction-to-programming | COMP6047 | CC BY-NC-SA | [link](https://ocw.mit.edu/courses/6-0001-introduction-to-computer-science-and-programming-in-python-fall-2016/) |
| Introduction to Python Programming | Udayan Das, Aubrey Lawson, Chris Mayfield, Narges Norouzi (OpenStax) | python-programming | — | CC BY 4.0 | [link](https://openstax.org/details/books/introduction-python-programming) |
| CS50's Introduction to Programming with Python (CS50P) | David J. Malan, Harvard University | python-programming | — | CC BY-NC-SA 4.0 | [link](https://cs50.harvard.edu/python/) |
| 6.092 Introduction to Programming in Java (January IAP 2010) | MIT OpenCourseWare (6.092 course staff) | java-programming | COMP6820 | CC BY-NC-SA | [link](https://ocw.mit.edu/courses/6-092-introduction-to-programming-in-java-january-iap-2010/) |
| 6.006 Introduction to Algorithms (Spring 2020) | Erik Demaine, Jason Ku, Justin Solomon (MIT) | data-structures-and-algorithms | COMP6048 | CC BY-NC-SA | [link](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/) |
| CS50's Introduction to Databases with SQL | Carter Zenke, Harvard University | database-systems | COMP6799 | CC BY-NC-SA 4.0 | [link](https://cs50.harvard.edu/sql/) |
| CS50's Web Programming with Python and JavaScript | Brian Yu, David J. Malan (Harvard University) | web-development | COMP6821 | CC BY-NC-SA 4.0 | [link](https://cs50.harvard.edu/web/) |
| CS50's Introduction to Artificial Intelligence with Python | Brian Yu, David J. Malan (Harvard University) | artificial-intelligence | COMP6065 | CC BY-NC-SA 4.0 | [link](https://cs50.harvard.edu/ai/) |
| CS50's Introduction to Cybersecurity | David J. Malan, Harvard University | cybersecurity | — | CC BY-NC-SA 4.0 | [link](https://cs50.harvard.edu/cybersecurity/) |
| Computer Networks: A Systems Approach | Larry Peterson, Bruce Davie | computer-networks | CPEN6247 | CC BY 4.0 | [link](https://book.systemsapproach.org/) |
| Calculus Volume 1 | Gilbert Strang, Edwin "Jed" Herman (OpenStax) | calculus | MATH6031 | CC BY-NC-SA 4.0 | [link](https://openstax.org/details/books/calculus-volume-1) |
| 18.06 Linear Algebra (Spring 2010) | Gilbert Strang (MIT) | linear-algebra | MATH6030 | CC BY-NC-SA | [link](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/) |
| Introductory Statistics 2e | Barbara Illowsky, Susan Dean (OpenStax) | statistics | STAT6171 | CC BY 4.0 | [link](https://openstax.org/details/books/introductory-statistics) |
| 18.05 Introduction to Probability and Statistics (Spring 2022) | Jeremy Orloff, Jennifer French Kamrin (MIT) | probability | STAT6171 | CC BY-NC-SA 4.0 | [link](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2022/) |
| 6.042J Mathematics for Computer Science (Spring 2015) | Eric Lehman, F. Thomson Leighton, Albert R. Meyer (MIT) | discrete-mathematics | MATH6025 | CC BY-NC-SA | [link](https://ocw.mit.edu/courses/6-042j-mathematics-for-computer-science-spring-2015/) |
| Entrepreneurship | Michael Laverty, Chris Littel (OpenStax) | entrepreneurship | ENTR6486 | CC BY-NC-SA 4.0 | [link](https://openstax.org/books/entrepreneurship/pages/preface) |
| Principles of Marketing | Maria Gomez Albrecht, Mark Green, Linda Hoffman (OpenStax) | marketing | — | CC BY-NC-SA 4.0 | [link](https://openstax.org/books/principles-marketing/pages/preface) |
| Principles of Accounting, Volume 1: Financial Accounting | Mitchell Franklin, Patty Graybeal, Dixon Cooper (OpenStax) | accounting | — | CC BY-NC-SA 4.0 | [link](https://openstax.org/details/books/principles-financial-accounting) |
| Principles of Management | David S. Bright, Anastasia H. Cortes and contributing authors (OpenStax) | business-management | ISYS6944 | CC BY-NC-SA 4.0 | [link](https://openstax.org/books/principles-management/pages/preface) |
| Principles of Economics 3e | Steven A. Greenlaw, David Shapiro, Daniel MacDonald (OpenStax) | economics | — | CC BY-NC-SA 4.0 | [link](https://openstax.org/details/books/principles-economics-3e) |

## Still to collect

No verified resource is listed yet for: Object-Oriented Programming, Software Engineering, Machine Learning, Operating Systems, Human-Computer Interaction. These subjects show an empty state instead of placeholder content.

Candidates to verify before adding (check the license on the provider's page, then add to `resources.json` and run the importer):
- Operating Systems: *Operating Systems: Three Easy Pieces* (Arpaci-Dusseau), free online; check its reuse terms (likely link-only).
- Machine Learning: *Dive into Deep Learning* (d2l.ai); confirm its license on the site.
- Software Engineering / OOP: MIT OpenCourseWare 6.005 *Software Construction*.
- Human-Computer Interaction: MIT OpenCourseWare user-interface design courses.

## What is never imported

University LMS content, lecturer slides, paid textbooks, scans, or anything whose license could not be confirmed. Students can report resources and notes for copyright; admins handle reports in **Admin → Reports**.
