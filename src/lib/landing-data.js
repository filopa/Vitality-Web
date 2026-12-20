export const IMG = {
  hero: "https://f003.backblazeb2.com/file/Video-Dolphin/Gemini_Generated_Image_gyotibgyotibgyot.jpg",
  doctor: "https://f003.backblazeb2.com/file/Video-Dolphin/Smiling+Doctor+in+Modern+Clinic.png",
  community: "https://f003.backblazeb2.com/file/Video-Dolphin/Remote+Work+in+a+Sunlit+Living+Room.png",
};

export const NAV_LINKS = [
  { label: "Home", href: "#home" },
  { label: "Professional verification", href: "#doctors" },
  { label: "Community", href: "#members" },
  { label: "About Us", href: "/#about" },
  { label: "FAQ", href: "#faq" },
];

export const VISION_POINTS = [
  { icon: "chat", title: "Better Communication", text: "Connecting community members with healthcare professionals." },
  { icon: "users", title: "Stronger Community", text: "Support, learn and grow together." },
  { icon: "shield", title: "Improved Access", text: "Healthcare, when and where you need it." },
];

export const DOCTOR_POINTS = [
  { icon: "user", title: "Professional Profile", text: "Showcase your expertise and experience." },
  { icon: "network", title: "Network & Collaborate", text: "Connect with colleagues and share knowledge." },
  { icon: "chat", title: "Community", text: "Join discussions and stay updated." },
];

export const MEMBER_POINTS = [
  { icon: "user", title: "Find Trusted Doctors", text: "Discover verified doctors and specialists." },
  { icon: "stetho", title: "Access Health Information", text: "Learn, ask, and make informed decisions." },
  { icon: "heart", title: "Community Support", text: "Share your story and get support." },
];

export const FEATURE_STATUS = { available: "Available Now", soon: "Coming Soon" };

export const FEATURES = [
  { icon: "user", title: "Professional Profiles", text: "Verified professional accounts and detailed profiles.", status: FEATURE_STATUS.available },
  { icon: "chat", title: "Secure Messaging", text: "Connect and communicate in a safe environment.", status: FEATURE_STATUS.available },
  { icon: "home", title: "Healthcare Community", text: "Join discussions, share experiences, and learn.", status: FEATURE_STATUS.available },
  { icon: "pen", title: "Account Management", text: "Your data, your control.", status: FEATURE_STATUS.available },
];

export const TRUST_POINTS = [
  { icon: "lock", title: "Data Privacy", text: "Your information is safe with us." },
  { icon: "check", title: "Verified Professionals", text: "A verification process for medical professionals." },
  { icon: "shield", title: "Responsible Content", text: "Trusted and reliable health information." },
];

export const FAQ_ITEMS = [
  {
    question: "How are healthcare professionals verified on Vitality?",
    answer:
      "Every member who requests professional verification submits their medical license, government ID, and a verification selfie. Our administrators review each document privately before granting a verified badge.",
  },
  {
    question: "Who can view my medical reports and health metrics?",
    answer:
      "Your medical reports are stored in private encrypted cloud storage and are visible only to you. A verified doctor can only view your reports after sending a request that you explicitly approve — and you can revoke access at any time.",
  },
  {
    question: "Can I message and call doctors directly on Vitality?",
    answer:
      "Yes. Vitality supports private real-time chat with photo, PDF, audio, and video attachments as well as one-to-one audio and video calls.",
  },
  {
    question: "Is Vitality free to join?",
    answer:
      "Creating an account, participating in the healthcare community, storing your health records, and connecting with verified professionals are free for members aged 18 and older.",
  },
];

// "Contact" was a dead "#" link, so it was removed. Add it back once you have a real page/email.
export const FOOTER_LINKS = [
  { label: "About Us", href: "/#about" },
  { label: "Privacy Policy", href: "/privacy" },
  { label: "Terms of Service", href: "/terms" },
];
