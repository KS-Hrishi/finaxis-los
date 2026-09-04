// Data Sharing Agreement (DSA) — the click-through a connector/partner firm must
// accept once, on behalf of the whole firm, before it can see any shared case.
//
// The gate matches on VERSION: bump DSA_VERSION whenever the text changes and every
// firm is prompted to re-accept the new version (their old acceptance is kept for audit).
// This is the single source of truth — the portal renders it and the acceptance record
// stores which version was agreed to.
export const DSA_VERSION = '1.0';
export const DSA_EFFECTIVE_DATE = '2026-08-26';

export const DSA = {
  version: DSA_VERSION,
  effectiveDate: DSA_EFFECTIVE_DATE,
  title: 'Data Sharing Agreement',
  intro:
    'This Agreement governs the sharing of confidential client information by FinAxis Wealth & Finance ' +
    '("FinAxis") with your firm ("the Partner") through the FinAxis Loan Origination System, for the sole ' +
    'purpose of preparing, processing and placing Working Capital loan proposals with banks and lenders.',
  sections: [
    {
      heading: '1. Purpose & Scope',
      body:
        'FinAxis shares information on specific cases with the Partner only to enable the Partner to help ' +
        'prepare and place a Working Capital loan proposal for the underlying client. The Partner may access ' +
        'a case only while it is actively shared with the Partner in the system.',
    },
    {
      heading: '2. Information Covered',
      body:
        'The shared information may include the client\'s identity and KYC details (PAN, GSTIN, Udyam, CIN), ' +
        'financial statements and CMA data, promoter and director particulars (including credit/CIBIL information), ' +
        'and documents uploaded against the case. All of it is confidential.',
    },
    {
      heading: '3. Permitted Use',
      body:
        'The Partner will use the shared information strictly for the loan proposal on the case for which it was ' +
        'shared, and for no other purpose. The Partner will not use it for marketing, profiling, or any unrelated ' +
        'business activity.',
    },
    {
      heading: '4. Confidentiality',
      body:
        'The Partner will keep the information strictly confidential, limit access to those of its staff who need ' +
        'it for the permitted purpose, and not disclose it publicly or to any unauthorised person.',
    },
    {
      heading: '5. No Onward Sharing',
      body:
        'The Partner will not sell, publish, or transfer the information to any third party, except to the specific ' +
        'bank or lender being approached for the loan, and then only to the extent necessary for that proposal.',
    },
    {
      heading: '6. Data Security',
      body:
        'The Partner will apply reasonable safeguards — access controls and secure storage — to protect the ' +
        'information, will not make unauthorised copies, and will promptly notify FinAxis of any suspected loss, ' +
        'leak, or unauthorised access.',
    },
    {
      heading: '7. Retention & Deletion',
      body:
        'The Partner will retain the information only for as long as needed for the permitted purpose. On a case ' +
        'being un-shared, on off-boarding, or on FinAxis\'s written request, the Partner will stop using the ' +
        'information and delete its copies, except where law requires it to be retained.',
    },
    {
      heading: '8. Compliance with Law',
      body:
        'The Partner will comply with all applicable laws of India relating to the information, including the ' +
        'Digital Personal Data Protection Act, 2023.',
    },
    {
      heading: '9. Term & Termination',
      body:
        'This Agreement takes effect when accepted and continues while any case remains shared with the Partner. ' +
        'FinAxis may revoke the Partner\'s access at any time. The confidentiality and deletion obligations survive ' +
        'termination.',
    },
    {
      heading: '10. Records & Updates',
      body:
        'FinAxis records this acceptance — the firm, the accepting user, the date and the version — for audit. ' +
        'FinAxis may update this Agreement; continued access after an update requires accepting the new version.',
    },
  ],
  acknowledgement:
    'I confirm that I am authorised to accept this Agreement on behalf of the Partner firm, and that the firm ' +
    'and all of its users will comply with it.',
};
