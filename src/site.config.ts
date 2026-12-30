// Business details shown on the policy pages and in structured data.
// Razorpay checks these pages during account activation: fill them in
// before going live.
export const SITE = {
  name: 'ExamPYQ',
  url: 'https://exampyq.store',
  /** The registered business or proprietor name on your Razorpay account. */
  legalName: '',
  /** Shown on Contact, Terms and Refund policy pages. */
  supportEmail: 'support@exampyq.store',
  /** Registered address for the Contact page (Razorpay asks for one). */
  address: '',
  /** Working days and hours for support replies. */
  supportHours: 'Monday to Saturday, 10 am to 6 pm IST',
  /** Days within which a refund request is accepted. */
  refundWindowDays: 7,
  /** How many phones and computers an account can be signed in on at once. */
  maxDevices: 3,
  /** Default bundle price in paise, used in copy before a bundle is known. */
  pricePaise: 10000,
  /** Show exam bodies' logos on covers. false shows their initials everywhere. */
  showLogos: true,
};
