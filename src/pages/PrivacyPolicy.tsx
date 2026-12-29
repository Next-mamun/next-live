import React from 'react';
import { ArrowLeft, ShieldCheck, Lock, Users, Database, Mail } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

const PrivacyPolicy: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-[#f0f2f5] dark:bg-black text-gray-900 dark:text-gray-100 p-4 md:p-8 font-sans pb-24">
      <div className="max-w-4xl mx-auto bg-white dark:bg-[#141416] rounded-2xl shadow-sm border border-gray-200 dark:border-gray-800 p-5 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-800 dark:text-gray-200 rounded-xl font-bold text-sm transition-colors"
          >
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
        </div>

        <div className="space-y-6">
          <header className="pb-5 border-b border-gray-200 dark:border-gray-800">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-[#1877F2] flex items-center justify-center mb-3">
              <ShieldCheck size={24} />
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-gray-900 dark:text-white">
              Next Privacy Policy
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-1">
              Last Updated: December 2026
            </p>
          </header>

          <section className="space-y-2.5 text-sm sm:text-base text-gray-700 dark:text-gray-300 leading-relaxed">
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">
              1. Information We Collect
            </h2>
            <p>
              Next collects the minimum information required to provide social networking,
              real-time messaging, and friend discovery—such as your username, display name,
              profile photo, optional email address, optional phone number (provided during
              account registration), and content you choose to share.
            </p>
          </section>

          <section className="space-y-3 bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-800 rounded-2xl p-4 sm:p-5 text-sm sm:text-base text-gray-700 dark:text-gray-300 leading-relaxed">
            <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Users size={20} className="text-[#1877F2] shrink-0" />
              <span>2. Contacts Permission (READ_CONTACTS) &amp; Friend Suggestions</span>
            </h2>
            <p>
              When you open the <strong>Friends</strong> section or tap <strong>Sync Contacts</strong>,
              Next requests permission to access your device&apos;s contacts (<code>READ_CONTACTS</code>)
              via the Android system permission prompt solely to upload your synced contact entries
              and help you discover people you know who are already using Next.
            </p>
            <ul className="list-disc pl-5 space-y-2 text-sm">
              <li>
                <strong>Direct Permission &amp; Optional Access:</strong> Permission is requested
                automatically when opening Friends (and whenever you tap Sync Contacts if not yet
                granted). If you deny permission, you can continue using Next normally and grant
                permission later via Sync Contacts.
              </li>
              <li>
                <strong>On-Device Hashing &amp; Encryption Before Upload:</strong> Phone numbers from
                your address book (and optional registration phone numbers with country code) are
                normalized into E.164 format and converted into one-way <strong>SHA-256</strong>{' '}
                cryptographic hashes on your device, while contact names are encrypted using{' '}
                <strong>AES-256-GCM</strong> before upload to our Supabase backend.
              </li>
              <li>
                <strong>Friend Discovery Matching:</strong> Uploaded contact hashes are matched
                against registered Next profiles solely to display personalized friend suggestions,
                automatically excluding existing friends, pending requests, and blocked users.
              </li>
              <li>
                <strong>Zero Third-Party Sale or Advertising:</strong> Next never sells, rents, or
                shares your contacts or phone hashes with third-party advertisers or data brokers.
              </li>
            </ul>
          </section>

          <section className="space-y-2.5 text-sm sm:text-base text-gray-700 dark:text-gray-300 leading-relaxed">
            <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Lock size={18} className="text-[#1877F2] shrink-0" />
              <span>3. Data Security &amp; Access Controls</span>
            </h2>
            <p>
              Synced contact hashes and encrypted contact labels are protected with Supabase Row
              Level Security (RLS) and authenticated HTTPS transport. Raw phone numbers and contact
              lists are never printed to application or server logs.
            </p>
          </section>

          <section className="space-y-2.5 text-sm sm:text-base text-gray-700 dark:text-gray-300 leading-relaxed">
            <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Database size={18} className="text-[#1877F2] shrink-0" />
              <span>4. Retention &amp; Contact</span>
            </h2>
            <p>
              Once contact permission is granted, synced contact records are retained in Supabase
              to power ongoing friend discovery and prevent duplicate friend-matching requests.
              Providing a phone number during registration is completely optional, and you can
              revoke Android contact access anytime in your device&apos;s App Settings.
            </p>
          </section>

          <section className="pt-4 border-t border-gray-200 dark:border-gray-800 text-sm text-gray-600 dark:text-gray-400">
            <p className="flex items-center gap-2 font-semibold text-gray-900 dark:text-white mb-1">
              <Mail size={16} className="text-[#1877F2]" />
              <span>Privacy Inquiries</span>
            </p>
            <p>
              For any privacy questions or account support, contact us at{' '}
              <a
                href="mailto:abdullahalmamun.next@gmail.com"
                className="text-[#1877F2] font-bold hover:underline"
              >
                abdullahalmamun.next@gmail.com
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
};

export default PrivacyPolicy;
