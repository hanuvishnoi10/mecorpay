import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { BrandMark } from '../../components/layout/UserLayout';

const SECTIONS: Array<{ title: string; items: string[] }> = [
  {
    title: '1. Overview and Scope',
    items: [
      'These Terms & Conditions apply to browsing MecorPay, creating an account, depositing funds, ordering digital gift cards, offering eligible gift cards, and requesting withdrawals.',
      'A "gift card" includes any eligible digital code, voucher, card number, or stored-value entitlement issued by its respective brand or authorised issuer.',
      'MecorPay acquires eligible gift cards from users or authorised sources and supplies them to buyers. Applicable service fees, exchange rates, or margins are displayed before you confirm a transaction. The original issuing brand remains responsible for its own redemption system.',
      'We are not the issuer of the gift cards and are not affiliated with or endorsed by any brand unless expressly stated. Brand names are used solely to identify the corresponding products.',
    ],
  },
  {
    title: '2. Acceptance, Eligibility and Account Security',
    items: [
      'By creating an account or submitting an order, you confirm that you have reviewed and agreed to these Terms & Conditions and our Privacy Policy.',
      'You must be at least 18 years old and legally able to enter into a contract, and you must not use the service where doing so or using a selected payment method is prohibited by law.',
      'You agree to provide accurate contact information and keep your login credentials confidential. Notify us promptly through our Support chat if you suspect unauthorised access to your account.',
      'We may request reasonable verification details to confirm account ownership, payment authenticity, gift card legitimacy, or compliance requirements, and may pause an order while reviewing a concern.',
      'We may restrict or suspend access in cases of suspected fraud, abuse, payment-provider restrictions, legal obligations, or serious breach of these terms, while preserving any legitimate statutory rights.',
    ],
  },
  {
    title: '3. Gift Card Details and Buyer Checks',
    items: [
      'Before placing an order, review the brand, face value, currency, price, availability, delivery method, expiry information (if known), supported channels, and redemption conditions shown on the product page.',
      'Certain gift cards may be intended solely for use in India, in Indian rupees, or on the Indian version of the brand website or app. International buyers are responsible for checking regional compatibility before ordering.',
      'Issuing brands may impose terms restricting transfer, resale, combining offers, partial use, balance checks, or specific product categories. Material restrictions known to us are communicated clearly.',
      'Please verify that your account and email address can receive the digital code, and treat every voucher code like cash. Do not publish or share it with anyone other than the intended recipient.',
      'You remain responsible for your own selection and handling once a valid card is supplied. This does not limit remedies where a card is invalid, incorrectly described, or undelivered due to our error.',
    ],
  },
  {
    title: '4. Orders, Pricing and Delivery',
    items: [
      'An order represents a request subject to availability, payment confirmation, security review, and acceptance. A binding transaction is formed when your order is accepted or fulfilled.',
      'Checkout displays the card value, applicable conversion rate, currency, and any platform fees before you confirm. Your bank, wallet, or blockchain network may charge separate transaction fees.',
      'If a material pricing or listing error occurs, we may contact you prior to fulfillment to correct or cancel the order and refund any collected balance.',
      'Digital gift card codes are delivered directly to your account Orders section and, where configured, your specified email address after manual review. Expected delivery timing may vary during periods of high volume.',
      'Never share your account password, one-time code, wallet recovery phrase, or private key in routine support messages. When troubleshooting, follow secure instructions and mask sensitive details where possible.',
    ],
  },
  {
    title: '5. UPI, Bank and Cryptocurrency Payments',
    items: [
      'Available payment methods, rates, and currencies are shown on the Deposit and Withdrawal screens. UPI and bank transfers depend on banking rails and provider availability and may occasionally be paused or delayed.',
      'For cryptocurrency deposits, checkout specifies the supported asset (USDT), compatible network (BEP20, TRC20, or ERC20), receiving address, and minimum deposit amount. Always verify the address and network carefully before sending, as blockchain transfers cannot be reversed.',
      'Network congestion, underpayments, overpayments, or manual verification reviews may delay crediting. Deposits are credited only after our team verifies receipt on the relevant network or bank statement.',
      'If a payment fails, is sent on an unsupported network, or differs from your submitted details, contact Support with your reference code and transaction hash (TXID/UTR). Recovery of wrong-network transfers is not guaranteed.',
      'Cryptocurrency is not represented as legal tender, government-backed, or risk-free. We may reject or pause a payment where required by security checks, provider rules, or applicable law.',
    ],
  },
  {
    title: '6. Final Sales, Complaints and Remedies',
    items: [
      'Completed gift card purchases are generally final. We do not offer refunds or exchanges for a change of mind, accidental selection, or a buyer deciding they no longer want a correctly supplied card, except where required by law.',
      'Nothing in this policy removes mandatory legal remedies where applicable, including for a card that is invalid upon delivery, carries an incorrect balance, is undelivered, or materially differs from its description.',
      'If you encounter an issue, contact us through the in-app Support section with your order reference, brand name, description, and relevant masked evidence. Never post full voucher codes publicly.',
      'We investigate complaints fairly and may consult the issuing brand or supplier to verify status. Where a refund is due, we will explain the amount, method, any applicable deductions, and expected timeline.',
      'Where applicable, refunds in cryptocurrency require verified wallet instructions and may reflect applicable valuation rates and network costs.',
    ],
  },
  {
    title: '7. Selling or Offering a Gift Card',
    items: [
      'When offering a gift card, you must provide accurate details regarding brand, value, balance, expiry, restrictions, source, and prior use. Submitting an offer does not obligate us to accept it.',
      'You represent that you lawfully own or control the card, acquired it legitimately, and have the right to transfer it. Stolen, fraudulent, duplicated, redeemed, frozen, or misdescribed cards are strictly prohibited.',
      'Once you agree to transfer a card, do not redeem, share, or retain the code for future use. Notify us immediately if you suspect unauthorised access.',
      'Before completing any transfer, the applicable amount, fees, payout method, and conditions are disclosed clearly. We may delay payout while investigating reasonable ownership or security concerns.',
    ],
  },
  {
    title: '8. Prohibited Conduct and Security',
    items: [
      'You must not use MecorPay for fraud, money laundering, sanctions evasion, illegal trade, payment or identity theft, or to assist scams (including impersonation demands to pay using gift cards).',
      'You must not submit another person’s credentials or payment details without permission, attempt unauthorised access, introduce malware, disrupt platform availability, scrape data, or misrepresent transactions.',
      'We may investigate suspicious activity, preserve relevant logs, restrict accounts, and cooperate with payment providers or authorities where reasonably necessary and lawful.',
      'Never send a wallet recovery phrase or private key to anyone claiming to represent MecorPay. Always independently verify unexpected requests asking for gift card codes.',
    ],
  },
  {
    title: '9. Liability and Brand Terms',
    items: [
      'Issuing brands control their own redemption platforms, merchant acceptance, and card rules. Our obligations apply to our own representations and fulfillment as supplier.',
      'To the extent permitted by law, we do not guarantee uninterrupted platform availability or that an issuing brand will maintain unchanged redemption terms.',
      'We are not responsible for losses caused solely by a user voluntarily disclosing a validly delivered code or failing to follow clearly stated network, address, or redemption requirements, except where non-excludable liability applies.',
      'If you have a dispute or concern, please reach out through our in-app Support section first so we can work toward a prompt resolution.',
    ],
  },
  {
    title: '10. Changes and Interpretation',
    items: [
      'We may update these Terms & Conditions to reflect changes in our services, security practices, or applicable legal requirements. The latest version is published on this page.',
      'Terms in effect at the time of your transaction generally apply to that order. Updates will not retroactively remove existing rights on prior completed transactions unless permitted by law.',
      'If any clause is found unenforceable, the remaining clauses continue in full effect. Where specific truthful order details differ from general text, the specific order details govern.',
    ],
  },
];

export const TermsPage: React.FC = () => (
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
          <h1 className="text-xl sm:text-2xl font-bold text-[#0F3D6E]">Terms &amp; Conditions</h1>
          <p className="text-xs text-[#64748B] mt-1">
            Gift card supply, payments, wallet transactions, and customer terms for MecorPay.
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
