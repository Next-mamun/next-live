import React, { useState } from 'react';
import { ArrowLeft, ShieldCheck, Lock, Users, Database, Mail } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

const PrivacyPolicy: React.FC = () => {
  const navigate = useNavigate();
  const [lang, setLang] = useState<'en' | 'bn'>('en');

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

          <div className="flex items-center gap-1 p-1 rounded-xl bg-gray-100 dark:bg-gray-900 border border-gray-200 dark:border-gray-800">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                lang === 'en'
                  ? 'bg-[#1877F2] text-white'
                  : 'text-gray-600 dark:text-gray-300 hover:text-gray-900'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLang('bn')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                lang === 'bn'
                  ? 'bg-[#1877F2] text-white'
                  : 'text-gray-600 dark:text-gray-300 hover:text-gray-900'
              }`}
            >
              বাংলা
            </button>
          </div>
        </div>

        {lang === 'en' ? (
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
        ) : (
          <div className="space-y-6">
            <header className="pb-5 border-b border-gray-200 dark:border-gray-800">
              <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-[#1877F2] flex items-center justify-center mb-3">
                <ShieldCheck size={24} />
              </div>
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-gray-900 dark:text-white">
                Next গোপনীয়তা নীতি (Privacy Policy)
              </h1>
              <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-1">
                সর্বশেষ আপডেট: ডিসেম্বর ২০২৬
              </p>
            </header>

            <section className="space-y-2.5 text-sm sm:text-base text-gray-700 dark:text-gray-300 leading-relaxed">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                ১. আমরা কী কী তথ্য সংগ্রহ করি
              </h2>
              <p>
                Next সোশ্যাল ও মেসেজিং সেবা পরিচালনার জন্য ন্যূনতম প্রয়োজনীয় তথ্য সংগ্রহ করে—যেমন আপনার
                ইউজারনেম, প্রদর্শিত নাম, প্রোফাইল ছবি, ঐচ্ছিক ইমেইল, একাউন্ট তৈরির সময় ঐচ্ছিকভাবে দেওয়া
                ফোন নম্বর (কান্ট্রি কোডসহ) এবং আপনার শেয়ার করা পোস্ট বা মেসেজ।
              </p>
            </section>

            <section className="space-y-3 bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-800 rounded-2xl p-4 sm:p-5 text-sm sm:text-base text-gray-700 dark:text-gray-300 leading-relaxed">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Users size={20} className="text-[#1877F2] shrink-0" />
                <span>২. কন্টাক্ট পারমিশন (READ_CONTACTS) এবং ফ্রেন্ড সাজেশন</span>
              </h2>
              <p>
                আপনি যখন <strong>Friends</strong> পেজে প্রবেশ করেন বা <strong>Sync Contacts</strong> বাটনে
                ক্লিক করেন, তখন আপনার পরিচিত যে সকল মানুষ ইতিমধ্যে Next ব্যবহার করছেন তাদের খুঁজে বের করতে
                এবং ফ্রেন্ড সাজেশন দেখাতে অ্যাপটি ডিভাইসের কন্টাক্ট পারমিশন (<code>READ_CONTACTS</code>) চায়।
              </p>
              <ul className="list-disc pl-5 space-y-2 text-sm">
                <li>
                  <strong>সরাসরি পারমিশন ও সিঙ্ক:</strong> Friends অপশনে ঢুকলে (এবং পারমিশন না থাকলে
                  প্রতিবার Sync Contacts-এ ক্লিক করলে) সিস্টেম পারমিশন চাওয়া হয়। পারমিশন দিলে আপনার
                  কন্টাক্টগুলো Supabase ডাটাবেসে আপলোড হয় এবং পরিচিত ইউজারদের সাজেশন দেখানো হয়। অনুমতি
                  না দিলেও আপনি অ্যাপের অন্যান্য ফিচার ব্যবহার করতে পারবেন।
                </li>
                <li>
                  <strong>ডিভাইসেই হ্যাশিং ও এনক্রিপশন:</strong> সার্ভারে পাঠানোর আগেই আপনার ফোনে
                  কন্টাক্টের নম্বরগুলো (এবং রেজিস্ট্রেশনের ঐচ্ছিক ফোন নম্বর) E.164 ফরম্যাটে নরমালাইজ করে
                  একমুখী <strong>SHA-256</strong> হ্যাশ এবং কন্টাক্টের নাম <strong>AES-256-GCM</strong>{' '}
                  এনক্রিপশনের মাধ্যমে সুরক্ষিত করা হয়। কাঁচা (Raw) ফোন নম্বর কোনো কনসোল বা লগে রাখা হয় না।
                </li>
                <li>
                  <strong>ম্যাচিং প্রক্রিয়া:</strong> হ্যাশ করা তথ্য শুধুমাত্র রেজিস্টার্ড Next ইউজারদের সাথে
                  মিলিয়ে ফ্রেন্ড সাজেশন দেখাতে ব্যবহৃত হয় (আপনার বর্তমান ফ্রেন্ড, পেন্ডিং রিকোয়েস্ট বা
                  ব্লক করা ইউজার বাদ দিয়ে)।
                </li>
                <li>
                  <strong>তৃতীয় পক্ষের সাথে শেয়ার নিষিদ্ধ:</strong> আপনার কন্টাক্ট তথ্য বা ফোন নম্বর কখনোই
                  বিজ্ঞাপনদাতা বা কোনো তৃতীয় পক্ষের কাছে বিক্রি বা শেয়ার করা হয় না।
                </li>
              </ul>
            </section>

            <section className="space-y-2.5 text-sm sm:text-base text-gray-700 dark:text-gray-300 leading-relaxed">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Lock size={18} className="text-[#1877F2] shrink-0" />
                <span>৩. ডেটা নিরাপত্তা</span>
              </h2>
              <p>
                আপলোড করা কন্টাক্ট হ্যাশ ও এনক্রিপ্টেড নাম কঠোর অ্যাক্সেস কন্ট্রোল (Row Level Security)
                এবং এনক্রিপ্টেড HTTPS কানেকশনের মাধ্যমে সংরক্ষিত থাকে।
              </p>
            </section>

            <section className="space-y-2.5 text-sm sm:text-base text-gray-700 dark:text-gray-300 leading-relaxed">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Database size={18} className="text-[#1877F2] shrink-0" />
                <span>৪. সংরক্ষণ ও ব্যবহারকারীর পছন্দ</span>
              </h2>
              <p>
                একাউন্ট তৈরির সময় ফোন নম্বর দেওয়া সম্পূর্ণ ঐচ্ছিক। কন্টাক্ট পারমিশন দেওয়ার পর ফ্রেন্ড
                সাজেশন চালু রাখতে সিঙ্ক করা ডেটা Supabase-এ সংরক্ষিত থাকে। আপনি যেকোনো সময় আপনার ফোনের
                Android App Settings থেকে কন্টাক্ট পারমিশন বন্ধ করতে পারবেন।
              </p>
            </section>

            <section className="pt-4 border-t border-gray-200 dark:border-gray-800 text-sm text-gray-600 dark:text-gray-400">
              <p className="flex items-center gap-2 font-semibold text-gray-900 dark:text-white mb-1">
                <Mail size={16} className="text-[#1877F2]" />
                <span>যোগাযোগ</span>
              </p>
              <p>
                গোপনীয়তা সংক্রান্ত যেকোনো প্রশ্নে যোগাযোগ করুন:{' '}
                <a
                  href="mailto:abdullahalmamun.next@gmail.com"
                  className="text-[#1877F2] font-bold hover:underline"
                >
                  abdullahalmamun.next@gmail.com
                </a>
                ।
              </p>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};

export default PrivacyPolicy;
