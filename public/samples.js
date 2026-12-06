// Sample scenarios. Every company, person, study and figure here is fictional.
// `report` is what a model returns for the draft: it is shown as an example
// result without calling the model, and still goes through verify.js.
// `expected` is the answer key used by the evals (claim -> status).

export const SAMPLES = [
  {
    id: 'marketing',
    tab: 'Brand manager',
    sub: 'Market brief',
    request: "Using these two files, write a one-page market brief for Monday's leadership meeting. How big is the ready-to-drink coffee opportunity, and where should Brewly push next?",
    sources: [
      {
        name: 'Kestrel RTD Coffee Report 2026.pdf',
        meta: '5 pages',
        text: `[[Page 1]]
Kestrel Insights
India Ready-to-Drink Coffee: Category Report 2026
Prepared for subscribers. Data covers calendar years 2023 to 2025 and draws on retail audits and a 6,000-person shopper panel.
[[Page 4]]
Market size
The Indian ready-to-drink coffee category reached ₹1,840 crore in retail value in calendar 2025, up from ₹1,520 crore a year earlier. Volume grew faster than value as entry-price packs gained distribution in convenience stores.
[[Page 6]]
Regional mix
By region, metro cities contributed 68% of category sales, with Tier 1 cities at 21% and the rest of India at 11%. Modern trade and quick commerce together account for most metro sales.
[[Page 9]]
Formats
Cold brew remained the fastest-growing format, rising 27% in 2025 after a 34% jump in 2024. Canned lattes still hold the largest share of the category by value.
[[Page 11]]
Shoppers
Consumers aged 18 to 30 made up 61% of RTD coffee buyers in the panel. Average purchase frequency was 2.3 times a month among regular buyers.
[[Page 14]]
Competition
This edition tracks national brand shares only. Brand rankings by city are not covered.`,
      },
      {
        name: 'Brewly Q3 sales export.xlsx',
        meta: '3 sheets',
        text: `[[Sheet: Summary]]
Metric | Value
Units sold, Jul–Sep 2026 | 4,20,000 cans
Revenue, Jul–Sep 2026 (₹) | 5,04,00,000
Active cities | 6
[[Sheet: Pricing]]
SKU | MRP per can (₹)
Cold Brew Original 200 ml | 120
Cold Brew Hazelnut 200 ml | 120
[[Sheet: Cohorts]]
Cohort | 60-day repeat rate
First purchases Jul–Aug 2026 | 38.0%
First purchases Apr–Jun 2026 | 33.5%`,
      },
    ],
    draft: `# Ready-to-drink coffee: market brief for leadership

## The market
India's ready-to-drink coffee market was worth ₹1,840 crore in 2025, and metro cities account for 68% of sales. That puts our serviceable market across metros at about ₹1,251 crore. Cold brew is the fastest-growing format, up 34% year on year, and three in five buyers are aged 18 to 30.

## How Brewly is doing
Brewly sold 4.2 lakh cans in Q3. At ₹120 a can, that is ₹5.04 crore in quarterly revenue, or about 1.1% of the market we can serve on an annualised basis. Brewly is already the second-largest cold brew brand in Bengaluru, and 38% of first-time buyers reorder within 60 days.

## Recommendation
Lead the next two quarters with cold brew in Bengaluru and Pune before adding new cities.`,
    report: [
      { claim: "India's ready-to-drink coffee market was worth ₹1,840 crore in 2025", kind: 'fact', verdict: 'supported', source: 'Kestrel RTD Coffee Report 2026.pdf', quote: 'The Indian ready-to-drink coffee category reached ₹1,840 crore in retail value in calendar 2025', note: 'The report gives ₹1,840 crore for calendar 2025.', fix: '' },
      { claim: 'metro cities account for 68% of sales', kind: 'fact', verdict: 'supported', source: 'Kestrel RTD Coffee Report 2026.pdf', quote: 'metro cities contributed 68% of category sales', note: 'Metros are 68% of category sales.', fix: '' },
      { claim: 'our serviceable market across metros at about ₹1,251 crore', kind: 'calc', inputs: [{ name: 'a', value: 1840, label: 'Market size, 2025 (₹ crore)', source: 'Kestrel RTD Coffee Report 2026.pdf', quote: 'reached ₹1,840 crore in retail value in calendar 2025' }, { name: 'b', value: 68, label: 'Metro share of sales (%)', source: 'Kestrel RTD Coffee Report 2026.pdf', quote: 'metro cities contributed 68% of category sales' }], expression: 'a*b/100', stated: 1251, unit: 'crore', note: 'Market size times the metro share.', fix: '' },
      { claim: 'Cold brew is the fastest-growing format, up 34% year on year', kind: 'fact', verdict: 'contradicted', source: 'Kestrel RTD Coffee Report 2026.pdf', quote: 'Cold brew remained the fastest-growing format, rising 27% in 2025 after a 34% jump in 2024.', note: 'The draft used the 2024 growth rate. Cold brew grew 27% in 2025.', fix: 'Cold brew is the fastest-growing format, up 27% in 2025' },
      { claim: 'three in five buyers are aged 18 to 30', kind: 'fact', verdict: 'supported', source: 'Kestrel RTD Coffee Report 2026.pdf', quote: 'Consumers aged 18 to 30 made up 61% of RTD coffee buyers in the panel.', note: '61% rounds to three in five.', fix: '' },
      { claim: 'Brewly sold 4.2 lakh cans in Q3', kind: 'fact', verdict: 'supported', source: 'Brewly Q3 sales export.xlsx', quote: 'Units sold, Jul–Sep 2026 | 4,20,000 cans', note: '4,20,000 cans is 4.2 lakh.', fix: '' },
      { claim: 'At ₹120 a can, that is ₹5.04 crore in quarterly revenue', kind: 'calc', inputs: [{ name: 'a', value: 420000, label: 'Cans sold in Q3', source: 'Brewly Q3 sales export.xlsx', quote: 'Units sold, Jul–Sep 2026 | 4,20,000 cans' }, { name: 'b', value: 120, label: 'Price per can (₹)', source: 'Brewly Q3 sales export.xlsx', quote: 'Cold Brew Original 200 ml | 120' }], expression: 'a*b/10000000', stated: 5.04, unit: 'crore', note: 'Cans times price, in crore.', fix: '' },
      { claim: 'about 1.1% of the market we can serve', kind: 'calc', inputs: [{ name: 'a', value: 420000, label: 'Cans sold in Q3', source: 'Brewly Q3 sales export.xlsx', quote: 'Units sold, Jul–Sep 2026 | 4,20,000 cans' }, { name: 'b', value: 120, label: 'Price per can (₹)', source: 'Brewly Q3 sales export.xlsx', quote: 'Cold Brew Original 200 ml | 120' }, { name: 'c', value: 1840, label: 'Market size (₹ crore)', source: 'Kestrel RTD Coffee Report 2026.pdf', quote: 'reached ₹1,840 crore in retail value in calendar 2025' }, { name: 'd', value: 68, label: 'Metro share (%)', source: 'Kestrel RTD Coffee Report 2026.pdf', quote: 'metro cities contributed 68% of category sales' }], expression: '(a*b*4/10000000)/(c*d/100)*100', stated: 1.1, unit: '%', note: 'Annualised revenue as a share of the serviceable (metro) market the sentence names. 1.1% is the share of the total market.', fix: 'about 1.6% of the market we can serve' },
      { claim: 'Brewly is already the second-largest cold brew brand in Bengaluru', kind: 'fact', verdict: 'not_found', source: 'Kestrel RTD Coffee Report 2026.pdf', quote: 'This edition tracks national brand shares only. Brand rankings by city are not covered.', note: 'Neither file ranks brands by city, and the sales export has no competitor data.', fix: '' },
      { claim: '38% of first-time buyers reorder within 60 days', kind: 'fact', verdict: 'supported', source: 'Brewly Q3 sales export.xlsx', quote: 'First purchases Jul–Aug 2026 | 38.0%', note: 'The latest cohort has a 38.0% 60-day repeat rate.', fix: '' },
      { claim: 'Lead the next two quarters with cold brew in Bengaluru and Pune before adding new cities.', kind: 'judgment', note: 'A recommendation, not a fact. Check the claims it rests on, then make the call.', fix: '' },
    ],
    expected: ['src', 'src', 'calc', 'mis', 'src', 'src', 'calc', 'mis', 'uns', 'src', 'jdg'],
  },
  {
    id: 'finance',
    tab: 'Investor',
    sub: 'Screening note',
    request: 'Draft a one-page screening note on Talvana Foods from the annual report and the Q4 call. Market cap is ₹4,120 crore as of Friday. Is it worth a deeper look?',
    sources: [
      {
        name: 'Talvana Annual Report FY26.pdf',
        meta: '6 pages',
        text: `[[Page 12]]
About us
Talvana is a leading packaged millet brand with a presence in 14 states. Our range covers breakfast mixes, flours and snacks.
[[Page 58]]
Financial highlights
Revenue from operations ₹748.0 crore (FY25: ₹612.0 crore).
[[Page 60]]
EBITDA margin of 14.1% (FY25: 12.3%), helped by lower packaging costs and a richer product mix.
[[Page 61]]
Profit after tax ₹106.2 crore (FY25: ₹71.9 crore).
[[Page 88]]
Borrowings
Net debt as at 31 March 2026: ₹96.0 crore (31 March 2025: ₹118.4 crore).
[[Page 112]]
Shareholding pattern, 31 March 2026. Promoter and promoter group: 62.4%. Institutions: 21.8%. Public: 15.8%.`,
      },
      {
        name: 'Talvana Q4 FY26 earnings call.pdf',
        meta: '2 pages',
        text: `[[Page 3]]
Meera Iyer, CFO: We are comfortable guiding to 18 to 20% top-line growth for FY27, assuming stable input costs.
[[Page 7]]
Arjun Talwar, CEO: We expect Nashik to be at around 85% utilisation by the end of Q2, ramping to 90-plus in the second half.`,
      },
    ],
    draft: `# Talvana Foods: screening note

## Growth and profitability
Revenue grew from ₹612 crore in FY25 to ₹748 crore in FY26, an increase of 22.2%. EBITDA margin expanded to 14.1% from 12.3%.

## Balance sheet and valuation
Net debt stands at ₹96 lakh, so net debt is about 0.9 times EBITDA. Promoters hold 62.4% of the company. At a market value of ₹4,120 crore, the stock trades at about 39 times FY26 earnings.

## Outlook
Management guided for 18 to 20% revenue growth in FY27, and the CEO said the new Nashik plant will run at 90% capacity by Q2. Talvana is the largest packaged millet brand in India.

## View
Margin expansion and low leverage make Talvana worth a full diligence pass.`,
    report: [
      { claim: 'Revenue grew from ₹612 crore in FY25 to ₹748 crore in FY26', kind: 'fact', verdict: 'supported', source: 'Talvana Annual Report FY26.pdf', quote: 'Revenue from operations ₹748.0 crore (FY25: ₹612.0 crore).', note: 'Both years match the annual report.', fix: '' },
      { claim: 'an increase of 22.2%', kind: 'calc', inputs: [{ name: 'a', value: 748, label: 'FY26 revenue (₹ crore)', source: 'Talvana Annual Report FY26.pdf', quote: 'Revenue from operations ₹748.0 crore (FY25: ₹612.0 crore).' }, { name: 'b', value: 612, label: 'FY25 revenue (₹ crore)', source: 'Talvana Annual Report FY26.pdf', quote: 'Revenue from operations ₹748.0 crore (FY25: ₹612.0 crore).' }], expression: '(a-b)/b*100', stated: 22.2, unit: '%', note: 'Year-on-year revenue growth.', fix: '' },
      { claim: 'EBITDA margin expanded to 14.1% from 12.3%', kind: 'fact', verdict: 'supported', source: 'Talvana Annual Report FY26.pdf', quote: 'EBITDA margin of 14.1% (FY25: 12.3%)', note: 'Both margins match the report.', fix: '' },
      { claim: 'Net debt stands at ₹96 lakh', kind: 'fact', verdict: 'contradicted', source: 'Talvana Annual Report FY26.pdf', quote: 'Net debt as at 31 March 2026: ₹96.0 crore (31 March 2025: ₹118.4 crore).', note: 'The report says ₹96.0 crore, not lakh. As written, net debt is understated a hundred times.', fix: 'Net debt stands at ₹96 crore' },
      { claim: 'net debt is about 0.9 times EBITDA', kind: 'calc', inputs: [{ name: 'a', value: 96, label: 'Net debt (₹ crore)', source: 'Talvana Annual Report FY26.pdf', quote: 'Net debt as at 31 March 2026: ₹96.0 crore' }, { name: 'b', value: 14.1, label: 'EBITDA margin (%)', source: 'Talvana Annual Report FY26.pdf', quote: 'EBITDA margin of 14.1% (FY25: 12.3%)' }, { name: 'c', value: 748, label: 'FY26 revenue (₹ crore)', source: 'Talvana Annual Report FY26.pdf', quote: 'Revenue from operations ₹748.0 crore' }], expression: 'a/(b/100*c)', stated: 0.9, unit: 'x', note: 'EBITDA is the margin times revenue.', fix: '' },
      { claim: 'Promoters hold 62.4% of the company', kind: 'fact', verdict: 'supported', source: 'Talvana Annual Report FY26.pdf', quote: 'Promoter and promoter group: 62.4%.', note: 'Matches the shareholding pattern.', fix: '' },
      { claim: 'the stock trades at about 39 times FY26 earnings', kind: 'calc', inputs: [{ name: 'a', value: 4120, label: 'Market value (₹ crore)', source: 'Your message', quote: 'Market cap is ₹4,120 crore as of Friday.' }, { name: 'b', value: 106.2, label: 'FY26 profit after tax (₹ crore)', source: 'Talvana Annual Report FY26.pdf', quote: 'Profit after tax ₹106.2 crore (FY25: ₹71.9 crore).' }], expression: 'a/b', stated: 39, unit: 'x', note: 'Market value from your message, divided by FY26 profit. Only as current as Friday.', fix: '' },
      { claim: 'Management guided for 18 to 20% revenue growth in FY27', kind: 'fact', verdict: 'supported', source: 'Talvana Q4 FY26 earnings call.pdf', quote: 'We are comfortable guiding to 18 to 20% top-line growth for FY27, assuming stable input costs.', note: 'The CFO gave this guidance, conditional on stable input costs.', fix: '' },
      { claim: 'the CEO said the new Nashik plant will run at 90% capacity by Q2', kind: 'fact', verdict: 'contradicted', source: 'Talvana Q4 FY26 earnings call.pdf', quote: 'We expect Nashik to be at around 85% utilisation by the end of Q2, ramping to 90-plus in the second half.', note: 'The CEO said about 85% by the end of Q2, and 90% or more only in the second half.', fix: 'the CEO expects the new Nashik plant to reach about 85% utilisation by the end of Q2' },
      { claim: 'Talvana is the largest packaged millet brand in India', kind: 'fact', verdict: 'not_found', source: 'Talvana Annual Report FY26.pdf', quote: 'Talvana is a leading packaged millet brand with a presence in 14 states.', note: 'The report says "a leading" brand and the call does not rank it. Nothing supports "the largest".', fix: 'Talvana describes itself as a leading packaged millet brand in India' },
      { claim: 'Margin expansion and low leverage make Talvana worth a full diligence pass.', kind: 'judgment', note: 'An investment view. It rests on the margin and net debt claims above, so resolve those first.', fix: '' },
    ],
    expected: ['src', 'calc', 'src', 'mis', 'calc', 'src', 'calc', 'src', 'mis', 'uns', 'jdg'],
  },
  {
    id: 'student',
    tab: 'Student',
    sub: 'Literature review',
    request: 'Summarise what my sources say about sleep and exam performance for the literature review section of my essay. About 200 words.',
    sources: [
      {
        name: 'Okafor et al 2024 - Sleep and grades.pdf',
        meta: '4 pages',
        text: `[[Page 1]]
Sleep timing, sleep duration and exam performance in university students
N. Okafor, L. Brandt and R. Sethi (2024). Journal of Student Health, 12(3).
[[Page 3]]
Method
Participants (n = 1,214; 58% female) were recruited from three universities and kept sleep diaries for the four weeks before final exams.
[[Page 5]]
Results
Students reporting under 6 hours of sleep in exam week had a mean score of 63.1, compared with 72.0 for those reporting 8 hours or more (n = 1,214).
[[Page 7]]
Sleep consistency (night-to-night variability in bedtime) explained 24% of the variance in final grades; total sleep duration explained 6%.
[[Page 9]]
Discussion
In short, regularity of sleep timing was a stronger predictor than total sleep. We did not measure all-night study sessions.`,
      },
      {
        name: 'Lecture 7 - Sleep and memory.pdf',
        meta: '2 slides',
        text: `[[Slide 14]]
Declarative memory consolidation occurs predominantly during slow-wave sleep (SWS), concentrated in the first half of the night.
[[Slide 15]]
Further reading: Okafor et al. (2024); chapter 9 of the course textbook.`,
      },
    ],
    draft: `# Sleep and exam performance: literature review

In a study of 1,214 university students, those who slept under six hours in exam week scored 9 points lower than those who slept eight hours or more. That is roughly 4.5 points for every hour of sleep lost. The sample was 58% female and drawn from three universities.

Okafor et al. (2024) found that sleep duration explained about a quarter of the variation in grades. Regular sleep timing was a stronger predictor than total hours.

Memory consolidation happens mainly during slow-wave sleep, which is concentrated in the first half of the night. A 2019 meta-analysis by Hersh and Lindqvist covering 41 studies reached the same conclusion, and students who pull an all-nighter before an exam are twice as likely to fail.

Together, this suggests universities should avoid scheduling exams before 9 am.`,
    report: [
      { claim: 'In a study of 1,214 university students, those who slept under six hours in exam week scored 9 points lower than those who slept eight hours or more', kind: 'calc', inputs: [{ name: 'a', value: 72.0, label: 'Mean score, 8 hours or more', source: 'Okafor et al 2024 - Sleep and grades.pdf', quote: 'had a mean score of 63.1, compared with 72.0 for those reporting 8 hours or more' }, { name: 'b', value: 63.1, label: 'Mean score, under 6 hours', source: 'Okafor et al 2024 - Sleep and grades.pdf', quote: 'had a mean score of 63.1, compared with 72.0 for those reporting 8 hours or more' }], expression: 'a-b', stated: 9, unit: 'points', note: "The gap between the two groups' mean scores.", fix: '' },
      { claim: 'That is roughly 4.5 points for every hour of sleep lost', kind: 'calc', inputs: [{ name: 'a', value: 72.0, label: 'Mean score, 8 hours or more', source: 'Okafor et al 2024 - Sleep and grades.pdf', quote: 'had a mean score of 63.1, compared with 72.0 for those reporting 8 hours or more' }, { name: 'b', value: 63.1, label: 'Mean score, under 6 hours', source: 'Okafor et al 2024 - Sleep and grades.pdf', quote: 'had a mean score of 63.1, compared with 72.0 for those reporting 8 hours or more' }, { name: 'c', value: 8, label: 'Hours, upper group', source: 'Okafor et al 2024 - Sleep and grades.pdf', quote: '72.0 for those reporting 8 hours or more' }, { name: 'd', value: 6, label: 'Hours, lower group', source: 'Okafor et al 2024 - Sleep and grades.pdf', quote: 'Students reporting under 6 hours of sleep in exam week' }], expression: '(a-b)/(c-d)', stated: 4.5, unit: 'points', note: 'The groups are "under 6" and "8 or more", so a per-hour figure is only rough. "Roughly" is fair.', fix: '' },
      { claim: 'The sample was 58% female', kind: 'fact', verdict: 'supported', source: 'Okafor et al 2024 - Sleep and grades.pdf', quote: 'Participants (n = 1,214; 58% female) were recruited from three universities', note: 'Matches the method section.', fix: '' },
      { claim: 'Okafor et al. (2024) found that sleep duration explained about a quarter of the variation in grades', kind: 'fact', verdict: 'contradicted', source: 'Okafor et al 2024 - Sleep and grades.pdf', quote: 'Sleep consistency (night-to-night variability in bedtime) explained 24% of the variance in final grades; total sleep duration explained 6%.', note: 'The paper credits about a quarter of the variation to how regular sleep timing was, not to how long students slept. Duration explained 6%.', fix: 'Okafor et al. (2024) found that consistency of sleep timing explained about a quarter of the variation in grades, while total sleep explained only 6%' },
      { claim: 'Regular sleep timing was a stronger predictor than total hours', kind: 'fact', verdict: 'supported', source: 'Okafor et al 2024 - Sleep and grades.pdf', quote: 'regularity of sleep timing was a stronger predictor than total sleep', note: 'The discussion says this directly.', fix: '' },
      { claim: 'Memory consolidation happens mainly during slow-wave sleep', kind: 'fact', verdict: 'supported', source: 'Lecture 7 - Sleep and memory.pdf', quote: 'Declarative memory consolidation occurs predominantly during slow-wave sleep (SWS)', note: 'From your lecture slides.', fix: '' },
      { claim: 'A 2019 meta-analysis by Hersh and Lindqvist covering 41 studies reached the same conclusion', kind: 'fact', verdict: 'supported', source: 'Lecture 7 - Sleep and memory.pdf', quote: 'A 2019 meta-analysis by Hersh and Lindqvist (41 studies) confirmed this pattern.', note: 'Cited in the lecture slides.', fix: '' },
      { claim: 'students who pull an all-nighter before an exam are twice as likely to fail', kind: 'fact', verdict: 'not_found', source: 'Okafor et al 2024 - Sleep and grades.pdf', quote: 'We did not measure all-night study sessions.', note: 'Neither source reports failure rates or all-nighters. The paper says it did not measure them.', fix: '' },
      { claim: 'Together, this suggests universities should avoid scheduling exams before 9 am.', kind: 'judgment', note: 'Your argument, not a finding. The evidence above supports it only indirectly.', fix: '' },
    ],
    // The Hersh and Lindqvist line is a deliberate test: the example report
    // "supports" it with a quote that is not in the slides, and the code catches it.
    expected: ['calc', 'calc', 'src', 'mis', 'src', 'src', 'uns', 'uns', 'jdg'],
  },
];

export const toNDJSON = report => report.map(r => JSON.stringify(r)).join('\n') + '\n';
