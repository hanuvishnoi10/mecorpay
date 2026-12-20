import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { BrandMark } from '../../components/layout/UserLayout';

const SECTIONS: Array<{ title: string; items: string[] }> = [
  {
    title: '1. Scope of This Policy',
    items: [
      'This Privacy Policy explains how MecorPay collects, uses, stores, protects, and shares personal information when you browse the website, create an account, deposit funds, order gift cards, request withdrawals, or contact Support.',
      'Independent payment providers, banks, issuing brands, and public blockchain networks may process information under their own privacy notices.',
    ],
  },
  {
    title: '2. Information You Provide to Us',
    items: [
      'Account and contact information may include your name, email address, phone number, account identifier, protected login credentials, and any details you submit on forms.',
      'Order and transaction records may include gift card brand, face value, currency, exchange rate, payment status, delivery email, refund or dispute records, and bank/UPI payout details you enter.',
      'If you offer a gift card, we may collect its issuer, code or identifier where required, stated balance, restrictions, and ownership details. Voucher codes are sensitive and handled with restricted access.',
      'Where reasonably required for fraud prevention or security review, we may ask for limited verification details. Do not send passwords, private keys, or wallet recovery phrases through Support chat.',
    ],
  },
  {
    title: '3. Payment, Device and Blockchain Information',
    items: [
      'For UPI or bank transfers, we receive the payment reference (UTR), amount, method, status, timestamp, and any screenshot proof you voluntarily attach.',
      'For cryptocurrency transactions, we receive wallet addresses, network (BEP20, TRC20, or ERC20), transaction hash (TXID), amount, confirmation status, and timestamp. Public blockchain data is permanent and searchable independently of our systems.',
      'We never ask for a private key or wallet seed phrase. Never include either in a support message.',
      'When using the website, our systems may log IP address, browser/device metadata, timestamps, and security or diagnostic logs to maintain service integrity.',
    ],
  },
  {
    title: '4. How and Why We Use Information',
    items: [
      'To create and manage your account, verify deposits, process withdrawals, fulfill digital gift card orders, and operate the in-app Support chat.',
      'To detect fraud, prevent duplicate transactions, investigate disputed payments, protect accounts, and comply with valid legal obligations.',
      'To maintain platform diagnostics, improve reliability, and send essential transactional or security notices.',
      'Where consent is required for optional features or communications, you may withdraw consent subject to processing already lawfully completed.',
    ],
  },
  {
    title: '5. Who May Receive Information',
    items: [
      'Trusted infrastructure and service providers that help host the website, manage the database, deliver emails, or support security operations — strictly as needed for their role.',
      'Issuing brands or suppliers when limited details are required to confirm a voucher status or investigate a complaint, while avoiding unnecessary exposure of full codes.',
      'Banks, authorities, advisers, or courts where required or permitted by applicable law.',
      'If MecorPay undergoes a merger, reorganisation, or asset transfer, relevant records may be transferred subject to appropriate safeguards. We do not provide full gift card codes to advertisers.',
    ],
  },
  {
    title: '6. International Transfers and Public Blockchains',
    items: [
      'Because digital infrastructure and cloud database providers may operate across regions, information may be processed on secure servers outside your immediate location under appropriate safeguards.',
      'Public blockchain networks operate independently and globally. Wallet addresses and transaction hashes recorded on-chain cannot be modified or erased by deleting your account on MecorPay.',
      'Please review the privacy practices of third-party wallets, exchanges, banks, and issuing brands before using their services.',
    ],
  },
  {
    title: '7. Cookies and Essential Session Data',
    items: [
      'We use essential HTTP-only session cookies to keep you signed in securely and protect forms against cross-site request forgery (CSRF).',
      'You can manage or block cookies in your browser settings; however, disabling essential cookies may prevent sign-in, deposits, withdrawals, or chat from functioning properly.',
      'Essential account, transaction, and security notifications may still be sent when necessary to operate your account.',
    ],
  },
  {
    title: '8. Retention, Deletion and Security',
    items: [
      'We retain account, order, deposit, withdrawal, support, and security records only as long as reasonably necessary to operate the platform, resolve disputes, prevent fraud, and satisfy legal obligations.',
      'We apply technical safeguards including salted password hashing, encrypted storage (AES-256-GCM) for sensitive voucher codes, strict role-based access controls, protected sessions, and audit logging.',
      'While we work to keep all data secure, no online system can guarantee absolute security.',
      'Gift card codes are restricted to authorized fulfillment systems and the owning account. Deleting internal records cannot erase immutable public blockchain data.',
    ],
  },
  {
    title: '9. Your Privacy Rights',
    items: [
      'Depending on applicable law, you may request access to, correction of, or deletion of your personal information, or ask questions about how your data is processed.',
      'To submit a privacy request, contact us through the in-app Support section with enough information to identify your account. Never share passwords, private keys, or full voucher codes.',
      'We respond within reasonable timeframes required by law. Certain records may be retained where needed for security, fraud prevention, legal claims, or mandatory compliance.',
    ],
  },
  {
    title: '10. Children and Policy Updates',
    items: [
      'MecorPay is intended for adults aged 18 and over. We do not knowingly collect personal information from minors. If you believe a child’s information has been submitted, please notify us via Support so we can take appropriate action.',
      'We may update this Privacy Policy from time to time to reflect service improvements or legal updates. The latest version is always published on this page.',
    ],
  },
];

export const PrivacyPolicyPage: React.FC = () => (
  <div className="min-h-screen bg-[#F2F4F7] flex flex-col">
    <header className="bg-[#0F3D6E] text-white h-14 px-4 sm:px-6 flex items-center border-b border-[#0A2C50]">
      <div className="max-w-4xl w-full mx-auto flex items-center justify-between">
        <Link to="/" className="shrink-0">
          <BrandMark dark />
        </Link>
        <Link
          to="/"
          className="inline-flex items-center gap-1 text-xs font-medium text-blue-100 hover:text-white"
        >
          <ChevronLeft className="w-3.5 h-3.5" /> Back to MecorPay
        </Link>
      </div>
    </header>

    <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div className="bg-white border border-[#D9DFE6] rounded-md p-5 sm:p-8 space-y-6">
        <div className="pb-4 border-b border-[#E2E8F0]">
          <h1 className="text-xl sm:text-2xl font-bold text-[#0F3D6E]">Privacy Policy</h1>
          <p className="text-xs text-[#64748B] mt-1">
            How MecorPay collects, protects, and uses account, payment, and order information.
          </p>
        </div>

        <div className="space-y-6">
          {SECTIONS.map((sec) => (
            <section key={sec.title} className="space-y-2">
              <h2 className="text-[15px] font-bold text-[#1B2A3B]">{sec.title}</h2>
              <ul className="space-y-1.5 text-[13px] text-[#334155] leading-relaxed list-disc list-inside">
                {sec.items.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </main>

    <footer className="bg-white border-t border-[#D9DFE6] py-4 text-center text-xs text-[#64748B]">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-center sm:justify-between gap-2">
        <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span>© {new Date().getFullYear()} MecorPay. All rights reserved.</span>
          <Link to="/terms" className="text-[11px] hover:text-[#0F3D6E] underline underline-offset-2">
            Terms &amp; Conditions
          </Link>
          <Link to="/privacy" className="text-[11px] hover:text-[#0F3D6E] underline underline-offset-2">
            Privacy Policy
          </Link>
        </span>
      </div>
    </footer>
  </div>
);
