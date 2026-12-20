"use client";

import { onAuthStateChanged, signOut } from "firebase/auth";
import { onValue, ref } from "firebase/database";
import {
  AlertCircle,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Droplet,
  ExternalLink,
  Link2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Ruler,
  Scale,
  Share2,
  User,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import BottomNav from "@/app/_components/dashboard/BottomNav";
import Post from "@/app/_components/posts/Post";
import ProfileAvatar from "@/app/_components/profile/ProfileAvatar";
import { useApp } from "@/lib/AppProvider";
import { authedFetch } from "@/lib/client/api";
import { removeCurrentCallPushSubscription } from "@/lib/client/call-push";
import { uploadToStorage } from "@/lib/client/upload";
import { getUsersByIds } from "@/lib/client/users";
import { auth, ensureFirebaseAuthPersistence, rtdb } from "@/lib/firebase";
import DashboardHeader from "../_components/dashboard/DashboardHeader";
import { EditProfileForm } from "../_components/profile/EditProfileForm";
import { EditVitals } from "../_components/profile/EditVitals";
import { UserSearchBox } from "../_components/users/UserSearchBox";
import ConfirmDialog from "../_components/ui/ConfirmDialog";
import DoctorAchievements from "./DoctorAchievements";
import DoctorApplication from "./DoctorApplication";

const GLASS_CARD =
  "rounded-2xl border border-border/70 bg-surface/90 text-surface-foreground shadow-[0_4px_16px_rgba(15,23,42,0.04)] backdrop-blur-sm transition-all hover:border-border hover:shadow-[0_6px_24px_rgba(15,23,42,0.07)]";

// Compress client uploaded image to lightweight WebP data URL

function calculateAge(birthdayStr) {
  if (!birthdayStr) return null;
  const birthDate = new Date(birthdayStr);
  if (Number.isNaN(birthDate.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const m = today.getMonth() - birthDate.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age;
}

function formatMemberDate(timestamp) {
  if (!timestamp) return null;
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function formatVitalUpdate(timestamp) {
  if (!timestamp) return null;
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime())
    ? String(timestamp)
    : date.toLocaleString();
}

const RELATIONSHIP_LABELS = {
  parent: {
    label: "Parent",
    reciprocal: "Child",
    color: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
  },
  child: {
    label: "Child",
    reciprocal: "Parent",
    color:
      "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  },
  sibling: {
    label: "Sibling",
    reciprocal: "Sibling",
    color:
      "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20",
  },
  spouse: {
    label: "Spouse",
    reciprocal: "Spouse",
    color: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
  },
  grandparent: {
    label: "Grandparent",
    reciprocal: "Grandchild",
    color:
      "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
  },
  grandchild: {
    label: "Grandchild",
    reciprocal: "Grandparent",
    color: "bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-500/20",
  },
};

export default function ProfileView() {
  const { user, userData, refreshUserData } = useApp();
  const fileInputRef = useRef(null);

  const [profile, setProfile] = useState({
    uid: userData?.uid || "",
    name: userData?.name || "User",
    username: userData?.username || "",
    email: userData?.email || "",
    phone: userData?.phone || "",
    country: userData?.country || "",
    gender: userData?.gender || "",
    birthday: userData?.birthday || "",
    bio: userData?.bio || "",
    type: userData?.type || "user",
    verified: userData?.verified || false,
    family: userData?.family || {},
    avatarURL:
      userData?.urlProfile ||
      userData?.photoURL ||
      userData?.avatarURL ||
      userData?.urlAvatar ||
      auth.currentUser?.photoURL ||
      "",
    memberSince:
      formatMemberDate(userData?.createdAt) ||
      formatMemberDate(auth.currentUser?.metadata?.creationTime) ||
      "",
  });

  const [vitals, setVitals] = useState({
    height: userData?.vitals?.height ?? null,
    weight: userData?.vitals?.weight ?? null,
    bloodType: userData?.vitals?.bloodType || "",
    bloodRh: userData?.vitals?.bloodRh || "POS",
    lastSynced: userData?.vitals?.lastSynced || null,
  });

  // Emergency Contact State
  const [emergencyContact, setEmergencyContact] = useState({
    name: userData?.emergencyContact?.name || "",
    relationship: userData?.emergencyContact?.relationship || "",
    phone: userData?.emergencyContact?.phone || "",
    notes: userData?.emergencyContact?.notes || "",
  });

  // Modal & Async states
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [isEditVitalsOpen, setIsEditVitalsOpen] = useState(false);
  const [isEditEmergencyOpen, setIsEditEmergencyOpen] = useState(false);
  const [percent, setPercent] = useState(false);
  const [isSignOutModalOpen, setIsSignOutModalOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isAddFamilyOpen, setIsAddFamilyOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [posts, setPosts] = useState([]);
  const [archivedPosts, setArchivedPosts] = useState([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [archivedPostsLoading, setArchivedPostsLoading] = useState(false);
  const [showArchivedPosts, setShowArchivedPosts] = useState(false);
  const [postingPost, setPostingPost] = useState(false);
  const [postText, setPostText] = useState("");
  const [postMedia, setPostMedia] = useState(null);
  const [postMediaProgress, setPostMediaProgress] = useState(0);
  const [savingEmergency, setSavingEmergency] = useState(false);
  const [addingFamily, setAddingFamily] = useState(false);
  const [removingFamilyId, setRemovingFamilyId] = useState(null);
  const [familyArr, setFamilyArr] = useState([]);
  const [familyType, setFamilyType] = useState([]);
  const [familyError, setFamilyError] = useState("");
  const [followersDialog, setFollowersDialog] = useState(false);
  const [followingDialog, setFollowingDialog] = useState(false);
  const [followers, setFollowers] = useState({});
  const [following, setFollowing] = useState({});
  const [toast, setToast] = useState(null);
  const [confirmDeletePostId, setConfirmDeletePostId] = useState(null);
  const [deletingPost, setDeletingPost] = useState(false);
  const [formError, setFormError] = useState("");
  const followerCount = Object.keys(followers).length;
  const followingCount = Object.keys(following).length;
  const [tempEmergency, setTempEmergency] = useState(emergencyContact);
  const [followersData, setFollowersData] = useState([]);
  const [followersLoading, setFollowersLoading] = useState(false);
  const [selected, setSelected] = useState([]);

  const showToast = useCallback((msg, variant = "success") => {
    setToast({ message: msg, variant });
    setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    const anyModalOpen =
      isEditVitalsOpen ||
      isEditEmergencyOpen ||
      isEditProfileOpen ||
      isShareModalOpen ||
      isAddFamilyOpen ||
      isSignOutModalOpen ||
      followersDialog ||
      followingDialog;
    if (!anyModalOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      setIsEditVitalsOpen(false);
      setIsEditEmergencyOpen(false);
      setIsEditProfileOpen(false);
      setIsShareModalOpen(false);
      setIsAddFamilyOpen(false);
      setIsSignOutModalOpen(false);
      setFollowersDialog(false);
      setFollowingDialog(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    followersDialog,
    followingDialog,
    isAddFamilyOpen,
    isEditEmergencyOpen,
    isEditProfileOpen,
    isEditVitalsOpen,
    isShareModalOpen,
    isSignOutModalOpen,
  ]);
  useEffect(() => {
    let active = true;
    let unsubscribeAuth = () => {};
    let unsubscribeUser = () => {};
    let unsubscribeFollowers = () => {};
    let unsubscribeFollowing = () => {};
    let unsubscribeFamily = () => {};
    ensureFirebaseAuthPersistence()
      .then(() => {
        if (!active) return;

        unsubscribeAuth = onAuthStateChanged(
          auth,
          (firebaseUser) => {
            unsubscribeUser();
            unsubscribeFollowers();
            unsubscribeFollowing();
            unsubscribeFamily();
            unsubscribeUser = () => {};
            unsubscribeFollowers = () => {};
            unsubscribeFollowing = () => {};
            unsubscribeFamily = () => {};

            setFollowers({});
            setFollowing({});
            setFamilyArr({});
            if (!firebaseUser) return;

            unsubscribeFollowers = onValue(
              ref(rtdb, `followers/${firebaseUser.uid}`),
              (snapshot) => {
                if (active && auth.currentUser?.uid === firebaseUser.uid) {
                  setFollowers(snapshot.val() ?? {});
                }
              },
              (error) => {
                console.error("Firebase followers subscription failed:", error);
              },
            );

            unsubscribeFollowing = onValue(
              ref(rtdb, `following/${firebaseUser.uid}`),
              (snapshot) => {
                if (active && auth.currentUser?.uid === firebaseUser.uid) {
                  setFollowing(snapshot.val() ?? {});
                }
              },
              (error) => {
                console.error("Firebase following subscription failed:", error);
              },
            );

            unsubscribeFamily = onValue(
              ref(rtdb, `family/${firebaseUser.uid}`),
              (snapshot) => {
                if (active && auth.currentUser?.uid === firebaseUser.uid) {
                  setFamilyArr(snapshot.val() ?? {});
                }
              },
              (error) => {
                console.error("Firebase family subscription failed:", error);
              },
            );
          },
          (error) => {
            console.error("Firebase Auth state subscription failed:", error);
          },
        );
      })
      .catch((error) => {
        console.error(
          "Firebase Auth persistence initialization failed:",
          error,
        );
      });

    return () => {
      active = false;
      unsubscribeAuth();
      unsubscribeUser();
      unsubscribeFollowers();
      unsubscribeFollowing();
      unsubscribeFamily();
    };
  }, []);

  useEffect(() => {
    if (!userData) return;
    setVitals({
      height: userData.vitals?.height ?? "",
      weight: userData.vitals?.weight ?? "",
      bloodType: userData.vitals?.bloodType || "",
      bloodRh: userData.vitals?.bloodRh || "POS",
      lastSynced: userData.vitals?.lastSynced || null,
    });

    setProfile({
      uid: userData.uid || "",
      name: userData.name || "User",
      username: userData.username || "",
      email: userData.email || "",
      phone: userData.phone || "",
      country: userData.country || "",
      gender: userData.gender || "",
      birthday: userData.birthday || "",
      bio: userData.bio || "",
      type: userData.type || "user",
      verified: userData.verified || false,
      avatarURL:
        userData.urlProfile ||
        userData.photoURL ||
        userData.avatarURL ||
        userData.urlAvatar ||
        user?.photoURL ||
        "",
      memberSince:
        formatMemberDate(userData.createdAt) ||
        formatMemberDate(user?.metadata?.creationTime) ||
        "",
    });
    setEmergencyContact(
      userData.emergencyContact ?? {
        name: "",
        relationship: "",
        phone: "",
        notes: "",
      },
    );
  }, [userData, user]);

  useEffect(() => {
    if (followersDialog) {
      const loadFollowers = async () => {
        setFollowersLoading(true);

        try {
          const people = await getUsersByIds(Object.keys(followers || {}));

          setFollowersData(Array.from(people.values()));
        } catch (error) {
          console.error("Failed to load followers:", error);
          setFollowersData([]);
        } finally {
          setFollowersLoading(false);
        }
      };
      loadFollowers();
    }
    if (followingDialog) {
      const loadFollowing = async () => {
        setFollowersLoading(true);

        try {
          const people = await getUsersByIds(Object.keys(following || {}));

          setFollowersData(Array.from(people.values()));
        } catch (error) {
          console.error("Failed to load following:", error);
          setFollowersData([]);
        } finally {
          setFollowersLoading(false);
        }
      };

      loadFollowing();
    }
  }, [followersDialog, followingDialog, followers, following]);
  const isDoctor = profile.type === "doctor";

  const displayHeight = Number(vitals?.height);
  const displayWeight = Number(vitals?.weight);
  const hasHeight = Number.isFinite(displayHeight) && displayHeight > 0;
  const hasWeight = Number.isFinite(displayWeight) && displayWeight > 0;
  const hasBloodType = Boolean(vitals?.bloodType);
  const bmi =
    hasHeight && hasWeight
      ? (displayWeight / (displayHeight / 100) ** 2).toFixed(1)
      : null;

  const getBmiStatus = (bmiValue) => {
    if (!bmiValue) return null;
    const val = Number.parseFloat(bmiValue);
    if (val < 18.5) return { label: "Underweight", color: "text-amber-500" };
    if (val < 25) return { label: "Healthy BMI", color: "text-emerald-500" };
    if (val < 30) return { label: "Overweight", color: "text-amber-500" };
    return { label: "Obese", color: "text-rose-500" };
  };

  const bmiStatus = getBmiStatus(bmi);
  const heightInInches = displayHeight / 2.54;
  const feet = Math.floor(heightInInches / 12);
  const inches = Math.round(heightInInches % 12);
  const weightLbs = hasWeight ? (displayWeight * 2.20462).toFixed(1) : null;
  const lastVitalsUpdate = formatVitalUpdate(vitals.lastSynced);
  const userAge = calculateAge(profile.birthday);
  const postCount = Number(userData?.postsCount);
  const profileStats = [
    { label: "posts", value: Number.isFinite(postCount) ? postCount : 0 },
    { label: "following", value: followingCount },
    { label: "followers", value: followerCount },
  ];

  // ── Handlers ─────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!user) return;
    let active = true;
    setPostsLoading(true);
    authedFetch("/api/auth/posts")
      .then((res) => res.json())
      .then((json) => {
        if (active && json.success) setPosts(json.data.posts);
      })
      .catch((err) => {
        console.error("Failed to load posts:", err);
        if (active) setPosts([]);
      })
      .finally(() => {
        if (active) setPostsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  useEffect(() => {
    if (!user || !showArchivedPosts) return;
    let active = true;
    setArchivedPostsLoading(true);
    authedFetch("/api/auth/posts?archived=true")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || !json.success)
          throw new Error(json.message || "Could not load archived posts.");
        if (active) setArchivedPosts(json.data.posts);
      })
      .catch((err) => {
        console.error("Failed to load archived posts:", err);
        if (active) showToast(err.message || "Could not load archived posts.");
      })
      .finally(() => {
        if (active) setArchivedPostsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [showArchivedPosts, showToast, user]);

  const handleCreatePost = async (e) => {
    e.preventDefault();
    if (!postText.trim() && !postMedia) return;
    setPostingPost(true);
    try {
      let media = null;
      if (postMedia) {
        const isVideo = postMedia.type.startsWith("video/");
        media = await uploadToStorage({
          kind: isVideo ? "post-video" : "post-image",
          file: postMedia,
          onProgress: setPostMediaProgress,
        });
      }
      const res = await authedFetch("/api/auth/posts", {
        method: "POST",
        body: JSON.stringify({ text: postText, media }),
      });
      const json = await res.json();
      if (!res.ok || !json.success)
        throw new Error(json.message || "Could not publish the post.");
      setPosts((current) => [
        {
          ...json.data.post,
          uid: user.uid,
          interactionUid: user.uid,
          interactionPostId: json.data.post.id,
          engagement: {
            likeCount: 0,
            commentCount: 0,
            repostCount: 0,
            likedByMe: false,
            repostedByMe: false,
          },
        },
        ...current,
      ]);
      setPostText("");
      setPostMedia(null);
      setPostMediaProgress(0);
      await refreshUserData();
      showToast("Post published.");
    } catch (err) {
      showToast(err.message || "Could not publish the post.", "error");
    } finally {
      setPostingPost(false);
    }
  };

  const handleDeletePost = (id) => {
    setConfirmDeletePostId(id);
  };

  const executeDeletePost = async () => {
    if (!confirmDeletePostId) return;
    const id = confirmDeletePostId;
    setDeletingPost(true);
    try {
      const res = await authedFetch("/api/auth/posts", {
        method: "DELETE",
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (!res.ok || !json.success)
        throw new Error(json.message || "Could not delete the post.");
      setPosts((current) => current.filter((post) => post.id !== id));
      setArchivedPosts((current) => current.filter((post) => post.id !== id));
      setConfirmDeletePostId(null);
      await refreshUserData();
      showToast("Post deleted.");
    } catch (err) {
      showToast(err.message || "Could not delete the post.", "error");
    } finally {
      setDeletingPost(false);
    }
  };

  const handleEditPost = async (post, text) => {
    const res = await authedFetch("/api/auth/posts", {
      method: "PATCH",
      body: JSON.stringify({ id: post.id, action: "edit", text }),
    });
    const json = await res.json();
    if (!res.ok || !json.success)
      throw new Error(json.message || "Could not edit the post.");
    const updatePosts = (current) =>
      current.map((item) =>
        item.id === post.id ? { ...item, ...json.data.post } : item,
      );
    if (post.archivedAt) setArchivedPosts(updatePosts);
    else setPosts(updatePosts);
    showToast("Post updated.");
  };

  const handleArchivePost = async (post, isArchived) => {
    const action = isArchived ? "restore" : "archive";
    const res = await authedFetch("/api/auth/posts", {
      method: "PATCH",
      body: JSON.stringify({ id: post.id, action }),
    });
    const json = await res.json();
    if (!res.ok || !json.success)
      throw new Error(
        json.message ||
          (isArchived
            ? "Could not restore the post."
            : "Could not archive the post."),
      );

    if (isArchived) {
      setArchivedPosts((current) =>
        current.filter((item) => item.id !== post.id),
      );
      setPosts((current) => [
        json.data.post,
        ...current.filter((item) => item.id !== post.id),
      ]);
      showToast("Post restored.");
    } else {
      setPosts((current) => current.filter((item) => item.id !== post.id));
      setArchivedPosts((current) => [
        json.data.post,
        ...current.filter((item) => item.id !== post.id),
      ]);
      showToast("Post archived.");
    }
    await refreshUserData();
  };

  // Save Emergency Contact
  const handleSaveEmergency = async (e) => {
    e.preventDefault();
    setFormError("");
    setSavingEmergency(true);

    try {
      const payload = {
        emergencyContact: {
          name: tempEmergency.name.trim(),
          relationship: tempEmergency.relationship.trim(),
          phone: tempEmergency.phone.trim(),
          notes: (tempEmergency.notes || "").trim(),
        },
      };

      const res = await authedFetch("/api/auth/user/profile", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Failed to save emergency contact.");
      }

      setEmergencyContact(payload.emergencyContact);
      await refreshUserData();
      setIsEditEmergencyOpen(false);
      showToast("Emergency contact saved to database!");
    } catch (err) {
      setFormError(err.message || "Could not save emergency contact.");
    } finally {
      setSavingEmergency(false);
    }
  };

  // Photo Upload Handler (Device file upload)

  async function convertImageToWebp(img, maxDimension, quality) {
    let width = img.width;
    let height = img.height;

    if (width > maxDimension || height > maxDimension) {
      if (width >= height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    const canvas = document.createElement("canvas");

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");

    if (!ctx) {
      throw new Error("Could not create canvas context");
    }

    ctx.drawImage(img, 0, 0, width, height);

    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error("Failed to convert image to WebP"));
            return;
          }

          resolve(blob);
        },
        "image/webp",
        quality,
      );
    });
  }

  async function convertImageToTwoWebpVariants(file) {
    const imageUrl = URL.createObjectURL(file);

    try {
      const img = new window.Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error("Failed to load image"));
        img.src = imageUrl;
      });

      const [mainBlob, thumbBlob] = await Promise.all([
        convertImageToWebp(img, 1200, 0.85),
        convertImageToWebp(img, 400, 0.75),
      ]);

      const baseName = file.name.replace(/\.[^/.]+$/, "");

      const mainWebp = new File([mainBlob], `${baseName}_main.webp`, {
        type: "image/webp",
      });

      const thumbWebp = new File([thumbBlob], `${baseName}_thumb.webp`, {
        type: "image/webp",
      });

      return {
        mainWebp,
        thumbWebp,
      };
    } finally {
      URL.revokeObjectURL(imageUrl);
    }
  }

  async function handleChangeProfilePhoto(originalFile, setPercent) {
    try {
      setPercent?.(5);

      const { mainWebp, thumbWebp } =
        await convertImageToTwoWebpVariants(originalFile);

      setPercent?.(10);

      const mainUploadResult = await uploadToStorage({
        kind: "profile-photo",
        file: mainWebp,

        onProgress: (progress) => {
          setPercent?.(10 + progress * 0.7);
        },
      });

      const mainUrl = mainUploadResult?.url || mainUploadResult;

      const thumbUploadResult = await uploadToStorage({
        kind: "profile-photo",
        file: thumbWebp,

        onProgress: (progress) => {
          setPercent?.(80 + progress * 0.2);
        },
      });

      const thumbUrl = thumbUploadResult?.url || thumbUploadResult;

      setPercent?.(100);

      const response = await authedFetch("/api/auth/user/avatar", {
        method: "PATCH",
        body: JSON.stringify({
          avatarURL: mainUrl.publicUrl,
          photoURL: thumbUrl.publicUrl,
        }),
      });
      const json = await response.json();
      if (!response.ok || !json.success)
        throw new Error(json.message || "Could not save your profile photo.");

      setProfile((current) => ({
        ...current,
        avatarURL: json.data.avatarURL,
      }));
      await refreshUserData();

      return {
        mainUrl,
        thumbUrl,
      };
    } catch (error) {
      console.error("Failed to change profile photo:", error);
      throw error;
    }
  }
  const handleProfilePhotoChange = async (event) => {
    const file = event.target.files?.[0];

    if (!file) return;

    try {
      await handleChangeProfilePhoto(file, setPercent);
    } catch (error) {
      console.error(error);
      showToast(error.message || "Failed to change profile photo.", "error");
    } finally {
      setPercent(0);
      event.target.value = "";
    }
  };

  const publicIdentifier = profile.username || profile.uid || "";
  const publicProfilePath = `/profile/${publicIdentifier}`;
  const handleCopyPublicLink = async () => {
    try {
      const fullUrl = `${window.location.origin}${publicProfilePath}`;
      await navigator.clipboard.writeText(fullUrl);
      setCopiedLink(true);
      showToast("Profile link copied to clipboard!");
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      showToast("Failed to copy link.");
    }
  };

  const handleShareProfile = async () => {
    const fullUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${publicProfilePath}`
        : publicProfilePath;
    const shareTitle = `${profile.name}'s Vitality Profile`;

    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          text: `View ${profile.name}'s verified profile on Vitality Health:`,
          url: fullUrl,
        });
        return;
      } catch (err) {
        if (err.name !== "AbortError") {
          setIsShareModalOpen(true);
        }
        return;
      }
    }
    setIsShareModalOpen(true);
  };

  // Family Member Management (reciprocal relationships via backend API)
  const handleAddFamilyMember = async (e) => {
    if (e) e.preventDefault();

    if (!selected || selected.length === 0) return;

    const members = selected.map((item) => ({
      targetUid: item.user?.uid,
      username: item.user?.username,
      type: familyType.find((relation) => relation.uid === item.user?.uid)
        ?.type,
    }));

    if (members.some((member) => !member.targetUid || !member.type)) {
      setFamilyError("Please choose a relationship for each selected person.");
      return;
    }

    setFamilyError("");
    setAddingFamily(true);

    try {
      const response = await authedFetch("/api/auth/user/family", {
        method: "POST",
        body: JSON.stringify({ members }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.message || "Could not link family member.");
      }

      const updatedFamily = json.data?.family || {};
      setProfile((prev) => ({ ...prev, family: updatedFamily }));
      setSelected([]);
      setFamilyType([]);
      setIsAddFamilyOpen(false);

      showToast("Family member linked successfully!");
      await refreshUserData();
    } catch (err) {
      console.error("Failed to link family member:", err);
      setFamilyError(err.message || "Could not link family member.");
    } finally {
      setAddingFamily(false);
    }
  };

  const handleRemoveFamilyMember = async (targetUid) => {
    if (!targetUid) return;
    setRemovingFamilyId(targetUid);
    try {
      const res = await authedFetch(
        `/api/auth/user/family?targetUid=${encodeURIComponent(targetUid)}`,
        { method: "DELETE" },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Failed to remove family member.");
      }
      const updatedFamily = json.data?.family || {};
      setProfile((prev) => ({ ...prev, family: updatedFamily }));
      showToast("Family member removed.");
      await refreshUserData();
    } catch (err) {
      showToast(err.message || "Could not remove family member.", "error");
    } finally {
      setRemovingFamilyId(null);
    }
  };

  const compactNumber = new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
  });

  const handleSignOut = async () => {
    try {
      await removeCurrentCallPushSubscription();
      await signOut(auth);
      window.location.assign("/login");
    } catch (error) {
      console.error("Firebase sign-out failed:", error);
      showToast("We couldn't sign you out. Please try again.", "error");
    }
  };

  return (
    <div className="min-h-dvh bg-background font-brand text-foreground antialiased lg:pl-24">
      <DashboardHeader />

      {/* Main Container */}
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 pb-32 pt-6 sm:px-6 lg:pb-16 lg:pt-8">
        {/* Toast Alert */}
        {toast?.message && (
          <div
            role={toast.variant === "error" ? "alert" : "status"}
            className={`fixed bottom-24 right-5 z-50 flex items-center gap-2.5 rounded-xl border bg-surface px-4 py-3 text-sm font-medium text-foreground shadow-xl lg:bottom-8 ${
              toast.variant === "error"
                ? "border-rose-500/40"
                : "border-emerald-500/30"
            }`}
          >
            {toast.variant === "error" ? (
              <AlertCircle className="size-5 text-rose-500" />
            ) : (
              <CheckCircle2 className="size-5 text-emerald-500" />
            )}
            <span>{toast.message}</span>
          </div>
        )}

        {/* 2-Column Responsive Layout */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* ================= LEFT COLUMN: User Card & Emergency Contact ================= */}

          <div className={`min-w-0 w-full p-5 ${GLASS_CARD} lg:col-span-4`}>
            {/* Username */}
            <div className="mb-4 flex items-center gap-1.5">
              <h2 className="truncate text-lg font-bold tracking-tight text-foreground">
                {profile.username || profile.name}
              </h2>
              {isDoctor && profile.verified && (
                <span
                  role="img"
                  title="Verified account"
                  aria-label="Verified account"
                  className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground"
                >
                  ✓
                </span>
              )}
            </div>

            {/* Avatar + stats */}
            <div className="flex items-center gap-5">
              <div className="relative shrink-0">
                {/* Story-style gradient ring */}
                <div className="rounded-full bg-gradient-to-r from-cyan-500 via-primary to-blue-600 dark:from-cyan-900 dark:via-primary dark:to-blue-900 p-[3px]">
                  <div className="relative size-20 overflow-hidden rounded-full border-[3px] border-surface bg-surface sm:size-24">
                    <ProfileAvatar
                      src={profile.avatarURL}
                      name={profile.name}
                      className="size-full rounded-full bg-primary/20"
                      sizes="96px"
                    />
                    {percent && Number(percent) < 100 && (
                      <div className="absolute inset-0 grid place-items-center rounded-full overflow-hidden">
                        {/* Water */}
                        <div
                          className="absolute bottom-0 left-0 w-full bg-primary/80 transition-all duration-700 ease-in-out"
                          style={{ height: `${Number(percent)}%` }}
                        >
                          {/* Animated waves */}
                          <div className="absolute -top-2 left-0 w-[200%] h-4 animate-wave">
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 1200 120"
                              preserveAspectRatio="none"
                              className="w-full h-full"
                            >
                              <path
                                d="M0,60 C150,120 350,0 600,60 C850,120 1050,0 1200,60 L1200,120 L0,120 Z"
                                fill="currentColor"
                                className="text-primary"
                              />
                            </svg>
                          </div>

                          <div className="absolute inset-0 bg-gradient-to-b from-white/10 to-transparent" />
                        </div>

                        {/* Percentage */}
                        <span className="relative z-10 text-xs font-medium text-primary-foreground drop-shadow">
                          {Math.round(Number(percent))}%
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Change Photo"
                  title="Change Photo"
                  disabled={Number(percent) !== 100 && percent}
                  className="absolute bottom-0 right-0 flex size-7 items-center justify-center rounded-full border-2 border-surface bg-primary text-primary-foreground shadow-md transition hover:scale-110 active:scale-95"
                >
                  <Camera className="size-3.5" />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleProfilePhotoChange}
                />
              </div>

              <ul className="flex flex-1 justify-around text-center">
                {profileStats.map(({ label, value }) => (
                  <li key={label}>
                    <button
                      type="button"
                      onClick={() => {
                        if (label === "followers") setFollowersDialog(true);
                        else if (label === "following")
                          setFollowingDialog(true);
                        else
                          document
                            .getElementById("posts")
                            ?.scrollIntoView({ behavior: "smooth" });
                      }}
                      className="flex flex-col items-center cursor-pointer gap-0.5 rounded-lg px-2 py-1 transition hover:bg-foreground/5"
                    >
                      <span className="text-base font-bold leading-tight text-foreground sm:text-lg">
                        {compactNumber.format(value)}
                      </span>
                      <span className="text-xs text-muted">{label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            {/* Name, category, bio */}
            <div className="mt-4 flex flex-col gap-0.5">
              <p className="text-sm font-bold text-foreground">
                {profile.name}
              </p>
              <p className="text-xs text-muted">
                {userData?.type === "doctor" && userData?.verified === true
                  ? userData?.specialty || "Verified Healthcare Professional"
                  : "Vitality Member"}
              </p>
              {profile.bio && (
                <p className="mt-1 text-sm leading-snug text-foreground">
                  {profile.bio}
                </p>
              )}
              <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                <Calendar className="size-3.5 text-primary" />
                Member since {profile.memberSince}
              </p>
            </div>

            {/* Status chips */}
            <div className="mt-3 flex flex-wrap gap-1.5">
              <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                Active
              </span>
              {profile.gender && (
                <span className="rounded-md bg-accent/60 px-2 py-0.5 text-xs font-semibold capitalize text-accent-foreground">
                  {profile.gender}
                </span>
              )}
              {userAge !== null && (
                <span className="rounded-md bg-accent/60 px-2 py-0.5 text-xs font-semibold text-accent-foreground">
                  {userAge} yrs
                </span>
              )}
            </div>

            {/* Action buttons */}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setFormError("");
                  setIsEditProfileOpen(true);
                }}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-foreground/5 py-2 text-sm font-semibold text-foreground transition hover:bg-foreground/10"
              >
                <Pencil className="size-3.5" />
                Edit profile
              </button>

              <button
                type="button"
                onClick={handleShareProfile}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-foreground/5 py-2 text-sm font-semibold text-foreground transition hover:bg-foreground/10"
              >
                <Share2 className="size-3.5" />
                Share profile
              </button>
            </div>

            {/* Contact & Location Details */}
            <div className="mt-4 flex w-full flex-col gap-2 rounded-xl border border-border/50 bg-background/50 p-3 text-left text-xs text-muted">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 truncate">
                  <Mail className="size-3.5 shrink-0 text-primary" />
                  <span className="truncate font-medium text-foreground">
                    {profile.email || "No email"}
                  </span>
                </div>
                <span
                  title="Email is locked to your account"
                  className="inline-flex shrink-0 items-center gap-1 rounded bg-muted/20 px-1.5 py-0.5 text-[10px] text-muted"
                >
                  <Lock className="size-2.5" /> Locked
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Phone className="size-3.5 shrink-0 text-primary" />
                <span className="font-medium text-foreground">
                  {profile.phone || "No phone added"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <MapPin className="size-3.5 shrink-0 text-primary" />
                <span>{profile.country || "Country not set"}</span>
              </div>
            </div>

            <Link
              href="/settings"
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-background py-2 text-xs font-semibold text-foreground transition hover:bg-accent"
            >
              Account &amp; Privacy Settings
            </Link>
            <button
              type="button"
              onClick={() => setIsSignOutModalOpen(true)}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/5 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-500/15 dark:text-rose-400"
            >
              Sign out
            </button>
          </div>

          {/* ================= RIGHT COLUMN ================= */}
          <div className="flex flex-col gap-6 lg:col-span-8">
            {userData?.requestedType === "doctor" &&
              userData?.type !== "doctor" && <DoctorApplication />}
            {userData?.type !== "doctor" &&
              userData?.requestedType !== "doctor" && (
                <div className={`flex flex-wrap items-center justify-between gap-4 p-5 ${GLASS_CARD}`}>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">
                      Are you a licensed healthcare professional?
                    </h3>
                    <p className="mt-0.5 text-xs text-muted">
                      Apply for verification to unlock a doctor badge,
                      achievements, and medical record requests.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await authedFetch("/api/auth/user/profile", {
                        method: "PATCH",
                        body: JSON.stringify({ requestedType: "doctor" }),
                      });
                      if (res.ok) {
                        await refreshUserData?.();
                        showToast(
                          "Doctor verification form unlocked below.",
                          "success",
                        );
                      }
                    }}
                    className="shrink-0 rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-sm transition hover:opacity-90"
                  >
                    Apply as a Doctor
                  </button>
                </div>
              )}
            {userData?.type === "doctor" && userData?.verified === true && (
              <DoctorAchievements />
            )}

            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
                    Health Metrics & Vitals
                  </h3>
                  <p className="text-xs text-muted">
                    {hasHeight || hasWeight || hasBloodType
                      ? `Saved measurements${lastVitalsUpdate ? ` • Last updated ${lastVitalsUpdate}` : ""}`
                      : "No measurements saved yet."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditVitalsOpen(true);
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm transition hover:opacity-90"
                >
                  <Pencil className="size-3" />
                  {hasHeight && hasWeight && hasBloodType
                    ? "Update Vitals"
                    : "Enter Your Vitals"}
                </button>
              </div>

              {/* Banner when vitals are not set yet */}
              {!hasHeight && !hasWeight && !hasBloodType && (
                <div className="flex items-center gap-2.5 rounded-xl border border-primary/30 bg-primary/10 p-3 text-xs text-foreground">
                  <AlertCircle className="size-4 shrink-0 text-primary" />
                  <span>
                    Add your own measurements to see them here. No sample health
                    data is shown.
                  </span>
                </div>
              )}

              {/* 3 Metric Cards (HEIGHT, WEIGHT, BLOOD TYPE) */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {/* HEIGHT CARD */}
                <button
                  type="button"
                  onClick={() => setIsEditVitalsOpen(true)}
                  className={`flex w-full cursor-pointer flex-col justify-between p-5 text-left transition hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${GLASS_CARD}`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="text-xs font-bold tracking-wider text-muted uppercase">
                      HEIGHT
                    </span>
                    <div className="grid size-8 place-items-center rounded-lg bg-teal-500/10 text-teal-600 dark:text-teal-400">
                      <Ruler className="size-4" />
                    </div>
                  </div>

                  <div className="mt-4 flex items-baseline gap-1.5">
                    {hasHeight ? (
                      <>
                        <span className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
                          {vitals.height}
                        </span>
                        <span className="text-sm font-semibold text-muted">
                          cm
                        </span>
                      </>
                    ) : (
                      <div className="flex flex-col">
                        <span className="text-3xl font-extrabold tracking-tight text-muted/60">
                          —
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex w-full items-center justify-between border-t border-border/60 pt-2 text-xs text-muted">
                    <span>
                      {hasHeight ? `${feet}' ${inches}"` : "Not set yet"}
                    </span>
                    <span className="text-teal-600 dark:text-teal-400 font-medium">
                      {hasHeight ? "Saved" : "Click to enter"}
                    </span>
                  </div>
                </button>

                {/* WEIGHT CARD */}
                <button
                  type="button"
                  onClick={() => setIsEditVitalsOpen(true)}
                  className={`flex w-full cursor-pointer flex-col justify-between p-5 text-left transition hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${GLASS_CARD}`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="text-xs font-bold tracking-wider text-muted uppercase">
                      WEIGHT
                    </span>
                    <div className="grid size-8 place-items-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                      <Scale className="size-4" />
                    </div>
                  </div>

                  <div className="mt-4 flex items-baseline gap-1.5">
                    {hasWeight ? (
                      <>
                        <span className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
                          {vitals.weight}
                        </span>
                        <span className="text-sm font-semibold text-muted">
                          kg
                        </span>
                      </>
                    ) : (
                      <div className="flex flex-col">
                        <span className="text-3xl font-extrabold tracking-tight text-muted/60">
                          —
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex w-full items-center justify-between border-t border-border/60 pt-2 text-xs text-muted">
                    <span>
                      {hasWeight ? `${weightLbs} lbs` : "Not set yet"}
                    </span>
                    {bmi && bmiStatus ? (
                      <span className={`font-semibold ${bmiStatus.color}`}>
                        BMI {bmi}
                      </span>
                    ) : (
                      <span className="text-blue-600 dark:text-blue-400 font-medium">
                        {hasWeight && hasHeight
                          ? "BMI unavailable"
                          : "Click to enter"}
                      </span>
                    )}
                  </div>
                </button>

                {/* BLOOD TYPE CARD */}
                <button
                  type="button"
                  onClick={() => setIsEditVitalsOpen(true)}
                  className={`flex w-full cursor-pointer flex-col justify-between p-5 text-left transition hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${GLASS_CARD}`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="text-xs font-bold tracking-wider text-muted uppercase">
                      BLOOD TYPE
                    </span>
                    <div className="grid size-8 place-items-center rounded-lg bg-rose-500/10 text-rose-500">
                      <Droplet className="size-4 fill-rose-500 text-rose-500" />
                    </div>
                  </div>

                  <div className="mt-4 flex items-baseline gap-2">
                    {hasBloodType ? (
                      <span className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
                        {vitals.bloodType}
                        {vitals.bloodRh === "POS" ? "+" : "-"}
                      </span>
                    ) : (
                      <div className="flex flex-col">
                        <span className="text-3xl font-extrabold tracking-tight text-muted/60">
                          —
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex w-full items-center justify-between border-t border-border/60 pt-2 text-xs text-muted">
                    <span>
                      {hasBloodType
                        ? `Rh ${vitals.bloodRh === "POS" ? "Positive" : "Negative"}`
                        : "Not set yet"}
                    </span>
                    <span className="font-medium text-foreground">
                      {hasBloodType ? "Saved" : "Click to select"}
                    </span>
                  </div>
                </button>
              </div>
            </div>
            {/* EMERGENCY CONTACT SECTION */}
            <div className={`flex flex-col gap-3 p-5 ${GLASS_CARD}`}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold tracking-tight text-foreground">
                    Emergency Contact
                  </h3>
                  <p className="text-xs text-muted">
                    Trusted person to contact in case of an emergency
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFormError("");
                    setTempEmergency({
                      name: emergencyContact?.name || "",
                      relationship: emergencyContact?.relationship || "",
                      phone: emergencyContact?.phone || "",
                      notes: emergencyContact?.notes || "",
                    });
                    setIsEditEmergencyOpen(true);
                  }}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm transition hover:opacity-90"
                >
                  <Pencil className="size-3" />
                  {emergencyContact?.name ? "Update" : "Add Contact"}
                </button>
              </div>
              {emergencyContact?.name ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/60 px-4 py-3 text-xs">
                  <div>
                    <p className="font-bold text-foreground">
                      {emergencyContact.name}
                      {emergencyContact.relationship
                        ? ` · ${emergencyContact.relationship}`
                        : ""}
                    </p>
                    <p className="mt-0.5 text-muted">
                      {emergencyContact.phone}
                    </p>
                  </div>
                  {emergencyContact.notes && (
                    <p className="w-full text-muted">
                      {emergencyContact.notes}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted">
                  No emergency contact added yet.
                </p>
              )}
            </div>

            {/* FAMILY MEMBERS SECTION */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold tracking-tight text-foreground sm:text-xl flex items-center gap-2">
                    <Users className="size-5 text-primary" />
                    Family Members
                  </h3>
                  <p className="text-xs text-muted">
                    Connected family members for shared care coordination
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFamilyType([]);
                    setFamilyError("");
                    setIsAddFamilyOpen(true);
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm transition hover:opacity-90"
                >
                  <UserPlus className="size-3.5" />
                  Add Member
                </button>
              </div>

              {/* Family Members Grid / Empty State */}
              {familyArr && Object.keys(familyArr).length > 0 ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {Object.values(familyArr).map((member) => {
                    const relMeta = RELATIONSHIP_LABELS[member.type] || {
                      label: member.type || "Family",
                      color: "bg-primary/10 text-primary border-primary/20",
                    };
                    const isPending = member.accepted === false;
                    const isIncomingInvite =
                      isPending &&
                      member.initiatedBy &&
                      member.initiatedBy !== userData?.uid;
                    return (
                      <div
                        key={member.id || member.username}
                        className={`flex flex-col justify-between p-4.5 ${GLASS_CARD}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            href={
                              member.id
                                ? `/profile/${encodeURIComponent(member.id)}`
                                : "#"
                            }
                            className="flex items-center gap-3 hover:opacity-85"
                          >
                            <div className="grid size-11 place-items-center rounded-xl border border-primary/20 bg-primary/10 font-bold text-primary">
                              {member.name?.[0]?.toUpperCase() || (
                                <User className="size-5" />
                              )}
                            </div>
                            <div>
                              <h4 className="text-sm font-bold text-foreground">
                                {member.name || "Family Member"}
                              </h4>
                              <p className="font-mono text-xs text-muted">
                                @{member.username}
                              </p>
                            </div>
                          </Link>

                          <div className="flex flex-col items-end gap-1">
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold capitalize ${relMeta.color}`}
                            >
                              {relMeta.label}
                            </span>
                            {isPending && (
                              <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                                {isIncomingInvite ? "Invited you" : "Pending"}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3 text-xs">
                          <span className="text-[11px] text-muted">
                            {isPending ? "Requested " : "Linked "}
                            {member.createdAt
                              ? formatMemberDate(member.createdAt)
                              : "Recently"}
                          </span>
                          <div className="flex items-center gap-2">
                            {isIncomingInvite && (
                              <button
                                type="button"
                                disabled={removingFamilyId === member.id}
                                onClick={async () => {
                                  setRemovingFamilyId(member.id);
                                  try {
                                    const res = await authedFetch(
                                      "/api/auth/user/family",
                                      {
                                        method: "PATCH",
                                        body: JSON.stringify({
                                          requesterUid: member.id,
                                          action: "accept",
                                        }),
                                      },
                                    );
                                    const json = await res.json().catch(() => ({}));
                                    if (res.ok && json.success) {
                                      setFamilyArr(json.data?.family || {});
                                      showToast(
                                        "Family link accepted!",
                                        "success",
                                      );
                                    }
                                  } finally {
                                    setRemovingFamilyId("");
                                  }
                                }}
                                className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
                              >
                                Accept
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={removingFamilyId === member.id}
                              onClick={() => handleRemoveFamilyMember(member.id)}
                              className="text-[11px] font-semibold text-rose-500 transition hover:text-rose-600 disabled:opacity-50"
                            >
                              {removingFamilyId === member.id
                                ? "Removing…"
                                : isIncomingInvite
                                  ? "Decline"
                                  : "Remove"}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div
                  className={`flex flex-col items-center justify-center p-6 text-center ${GLASS_CARD} border-dashed`}
                >
                  <div className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary mb-2">
                    <Users className="size-6" />
                  </div>
                  <p className="text-sm font-bold text-foreground">
                    No Family Members Linked
                  </p>
                  <p className="text-xs text-muted mt-1 max-w-[280px]">
                    Connect parents, children, spouse, or siblings to coordinate
                    care and emergency access.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setFamilyType([]);
                      setFamilyError("");
                      setIsAddFamilyOpen(true);
                    }}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary transition hover:bg-primary hover:text-primary-foreground"
                  >
                    <UserPlus className="size-3.5" />
                    Link First Member
                  </button>
                </div>
              )}
            </div>
            {/* 3. POSTS SECTION */}
            <div id="posts" className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-widest text-muted">
                    Posts
                  </h3>
                  <p className="text-xs text-muted">
                    Share an update with the Vitality community.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowArchivedPosts((visible) => !visible)}
                  aria-expanded={showArchivedPosts}
                  className="shrink-0 rounded-full border border-border px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-accent"
                >
                  {showArchivedPosts ? "Hide archive" : "View archive"}
                </button>
              </div>

              <form
                onSubmit={handleCreatePost}
                className={`${GLASS_CARD} flex flex-col gap-3 p-4`}
              >
                <textarea
                  value={postText}
                  onChange={(e) => setPostText(e.target.value)}
                  maxLength={500}
                  rows={3}
                  placeholder="What would you like to share?"
                  className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                />
                {postMedia && (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-primary/5 px-3 py-2 text-xs">
                    <span className="truncate text-muted">
                      {postMedia.name}
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      {postMediaProgress > 0 && postMediaProgress < 100 && (
                        <span>{postMediaProgress}%</span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setPostMedia(null);
                          setPostMediaProgress(0);
                        }}
                        aria-label="Remove attached media"
                        className="rounded p-0.5 text-muted hover:bg-accent hover:text-foreground"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <label className="cursor-pointer rounded-lg border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-accent">
                    Add photo or video
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
                      className="hidden"
                      onChange={(e) =>
                        setPostMedia(e.target.files?.[0] ?? null)
                      }
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={postingPost || (!postText.trim() && !postMedia)}
                    className="rounded-full bg-primary px-5 py-2 text-xs font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {postingPost
                      ? postMedia?.type.startsWith("video/")
                        ? "Uploading video…"
                        : "Publishing…"
                      : "Publish"}
                  </button>
                </div>
              </form>

              {postsLoading ? (
                <p className="text-sm text-muted">Loading posts…</p>
              ) : posts.length === 0 ? (
                <div
                  className={`${GLASS_CARD} p-5 text-center text-sm text-muted`}
                >
                  No posts yet.
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {posts.map((post) => (
                    <Post
                      key={post.id}
                      post={post}
                      currentUid={user?.uid}
                      onDelete={handleDeletePost}
                      onEdit={handleEditPost}
                      onArchive={handleArchivePost}
                      onEngagementChange={(updatedPost, engagement) =>
                        setPosts((current) =>
                          current.map((item) =>
                            item.id === updatedPost.id
                              ? { ...item, engagement }
                              : item,
                          ),
                        )
                      }
                    />
                  ))}
                </div>
              )}
              {showArchivedPosts && (
                <div className="flex flex-col gap-3">
                  <h4 className="text-xs font-bold uppercase tracking-widest text-muted">
                    Archived posts
                  </h4>
                  {archivedPostsLoading ? (
                    <p className="text-sm text-muted">
                      Loading archived posts…
                    </p>
                  ) : archivedPosts.length === 0 ? (
                    <div
                      className={`${GLASS_CARD} p-5 text-center text-sm text-muted`}
                    >
                      No archived posts.
                    </div>
                  ) : (
                    archivedPosts.map((post) => (
                      <Post
                        key={post.id}
                        post={post}
                        currentUid={user?.uid}
                        isArchived
                        onDelete={handleDeletePost}
                        onEdit={handleEditPost}
                        onArchive={handleArchivePost}
                      />
                    ))
                  )}
                </div>
              )}
            </div>

            {/* 4. HEALTH DEVICE CONNECTIONS */}
            <div className="flex flex-col gap-3">
              <div className={`${GLASS_CARD} p-5`}>
                <h3 className="text-sm font-bold text-foreground">
                  Health device connections
                </h3>
                <p className="mt-1 text-xs leading-5 text-muted">
                  Automatic syncing with Apple Health and Fitbit is not
                  available yet. Measurements entered above are saved to your
                  Vitality profile.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* ================= EDIT VITALS MODAL ================= */}
      {isEditVitalsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => setIsEditVitalsOpen(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-vitals-title"
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-2xl"
          >
            <EditVitals
              setIsEditVitalsOpen={setIsEditVitalsOpen}
              showToast={showToast}
            />
          </div>
        </div>
      )}

      {/* ================= EDIT EMERGENCY CONTACT MODAL ================= */}
      {isEditEmergencyOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => setIsEditEmergencyOpen(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-emergency-title"
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <h3
                id="edit-emergency-title"
                className="text-lg font-bold text-foreground"
              >
                Edit Emergency Contact
              </h3>
              <button
                type="button"
                onClick={() => setIsEditEmergencyOpen(false)}
                className="rounded-lg p-1 text-muted hover:bg-accent hover:text-foreground"
              >
                <X className="size-5" />
              </button>
            </div>

            {formError && (
              <div className="mt-3 flex items-center gap-2 rounded-xl bg-red-500/10 p-3 text-xs font-medium text-red-600 dark:text-red-400">
                <AlertCircle className="size-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form
              onSubmit={handleSaveEmergency}
              className="mt-4 flex flex-col gap-4"
            >
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="contact-name"
                  className="text-xs font-semibold text-muted uppercase"
                >
                  Contact Full Name
                </label>
                <input
                  id="contact-name"
                  type="text"
                  value={tempEmergency.name}
                  onChange={(e) =>
                    setTempEmergency({
                      ...tempEmergency,
                      name: e.target.value,
                    })
                  }
                  required
                  placeholder="e.g. James Richardson"
                  className="w-full rounded-xl border border-border bg-background px-4 py-2.5 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="contact-rel"
                  className="text-xs font-semibold text-muted uppercase"
                >
                  Relationship
                </label>
                <input
                  id="contact-rel"
                  type="text"
                  value={tempEmergency.relationship}
                  onChange={(e) =>
                    setTempEmergency({
                      ...tempEmergency,
                      relationship: e.target.value,
                    })
                  }
                  required
                  placeholder="e.g. Spouse, Father, Mother, Sibling, Doctor"
                  className="w-full rounded-xl border border-border bg-background px-4 py-2.5 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="contact-phone"
                  className="text-xs font-semibold text-muted uppercase"
                >
                  Phone Number
                </label>
                <input
                  id="contact-phone"
                  type="tel"
                  value={tempEmergency.phone}
                  onChange={(e) =>
                    setTempEmergency({
                      ...tempEmergency,
                      phone: e.target.value,
                    })
                  }
                  required
                  placeholder="+1 (555) 012-3456"
                  className="w-full rounded-xl border border-border bg-background px-4 py-2.5 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="contact-notes"
                  className="text-xs font-semibold text-muted uppercase"
                >
                  Emergency Notes / Directives
                </label>
                <input
                  id="contact-notes"
                  type="text"
                  value={tempEmergency.notes || ""}
                  onChange={(e) =>
                    setTempEmergency({
                      ...tempEmergency,
                      notes: e.target.value,
                    })
                  }
                  placeholder="e.g. Authorized medical decision surrogate, Penicillin allergy"
                  className="w-full rounded-xl border border-border bg-background px-4 py-2.5 text-sm text-foreground outline-none transition focus:border-primary"
                />
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2.5 border-t border-border/60 pt-4">
                {emergencyContact?.name ? (
                  <button
                    type="button"
                    disabled={savingEmergency}
                    onClick={async () => {
                      setSavingEmergency(true);
                      setFormError("");
                      try {
                        const res = await authedFetch(
                          "/api/auth/user/profile",
                          {
                            method: "PATCH",
                            body: JSON.stringify({ emergencyContact: null }),
                          },
                        );
                        if (!res.ok) {
                          throw new Error("Could not remove emergency contact.");
                        }
                        setEmergencyContact({
                          name: "",
                          relationship: "",
                          phone: "",
                          notes: "",
                        });
                        setIsEditEmergencyOpen(false);
                        showToast("Emergency contact removed.", "success");
                      } catch (err) {
                        setFormError(
                          err.message || "Could not remove emergency contact.",
                        );
                      } finally {
                        setSavingEmergency(false);
                      }
                    }}
                    className="rounded-xl border border-rose-500/30 px-3.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-400"
                  >
                    Remove contact
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsEditEmergencyOpen(false)}
                    className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-accent"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEmergency}
                    className="rounded-xl bg-primary px-5 py-2 text-xs font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
                  >
                    {savingEmergency ? "Saving…" : "Save Contact"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= EDIT PROFILE INFO MODAL ================= */}
      {isEditProfileOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => setIsEditProfileOpen(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-profile-title"
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between border-b border-border/60 pb-3">
              <h2 id="edit-profile-title" className="text-lg font-bold text-foreground">
                Edit Profile
              </h2>
              <button
                type="button"
                onClick={() => setIsEditProfileOpen(false)}
                aria-label="Close edit profile"
                className="rounded-lg p-1 text-muted hover:bg-accent hover:text-foreground"
              >
                <X className="size-5" />
              </button>
            </div>
            <EditProfileForm
              setIsEditProfileOpen={setIsEditProfileOpen}
              isEditProfileOpen={isEditProfileOpen}
            />
          </div>
        </div>
      )}

      {/* ================= EDIT PROFILE INFO MODAL ================= */}
      {followingDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => setFollowingDialog(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="following-title"
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between border-b border-border/60 pb-3">
              <h2 id="following-title" className="text-lg font-bold text-foreground">
                Following
              </h2>
              <button
                type="button"
                onClick={() => setFollowingDialog(false)}
                aria-label="Close following list"
                className="rounded-lg p-1 text-muted hover:bg-accent hover:text-foreground"
              >
                <X className="size-5" />
              </button>
            </div>

            {followersLoading ? (
              <p className="py-6 text-center text-sm text-muted">
                Loading...
              </p>
            ) : followersData.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted">
                No following yet.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {followersData.map((person) => (
                  <Link
                    key={person.uid}
                    href={`/profile/${encodeURIComponent(person.username || person.uid)}`}
                    onClick={() => setFollowingDialog(false)}
                    className="flex items-center gap-3 py-3 transition hover:bg-accent/40 rounded-lg px-2"
                  >
                    {/* Profile Image */}
                    {person.photoURL ? (
                      <Image
                        src={person.photoURL}
                        alt={person.name || "User"}
                        width={48}
                        height={48}
                        unoptimized
                        className="h-11 w-11 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary/15 text-base font-bold text-primary">
                        {person.name?.[0]?.toUpperCase() || "V"}
                      </div>
                    )}

                    {/* User Info */}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {person.name || "Vitality Member"}
                      </p>
                      {person.username && (
                        <p className="truncate text-xs text-muted">
                          @{person.username}
                        </p>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= FOLLOWERS MODAL ================= */}
      {followersDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => setFollowersDialog(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="followers-title"
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between border-b border-border/60 pb-3">
              <h2 id="followers-title" className="text-lg font-bold text-foreground">
                Followers
              </h2>
              <button
                type="button"
                onClick={() => setFollowersDialog(false)}
                aria-label="Close followers list"
                className="rounded-lg p-1 text-muted hover:bg-accent hover:text-foreground"
              >
                <X className="size-5" />
              </button>
            </div>

            {followersLoading ? (
              <p className="py-6 text-center text-sm text-muted">
                Loading...
              </p>
            ) : followersData.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted">
                No followers yet.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {followersData.map((person) => (
                  <Link
                    key={person.uid}
                    href={`/profile/${encodeURIComponent(person.username || person.uid)}`}
                    onClick={() => setFollowersDialog(false)}
                    className="flex items-center gap-3 py-3 transition hover:bg-accent/40 rounded-lg px-2"
                  >
                    {/* Profile Image */}
                    {person.photoURL ? (
                      <Image
                        src={person.photoURL}
                        alt=""
                        width={48}
                        height={48}
                        unoptimized
                        className="h-11 w-11 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary/15 text-base font-bold text-primary">
                        {person.name?.[0]?.toUpperCase() || "V"}
                      </div>
                    )}

                    {/* User Info */}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {person.name || "Vitality Member"}
                      </p>
                      {person.username && (
                        <p className="truncate text-xs text-muted">
                          @{person.username}
                        </p>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= ADD FAMILY MEMBER MODAL ================= */}
      {isAddFamilyOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => setIsAddFamilyOpen(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-family-title"
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <div className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
                  <Users className="size-4" />
                </div>
                <h3
                  id="add-family-title"
                  className="text-base font-bold text-foreground"
                >
                  Link Family Member
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddFamilyOpen(false)}
                className="rounded-lg p-1 text-muted hover:bg-accent hover:text-foreground"
              >
                <X className="size-5" />
              </button>
            </div>

            <form
              onSubmit={handleAddFamilyMember}
              className="mt-4 flex flex-col gap-4"
            >
              <p className="text-xs text-muted leading-relaxed">
                Search for a family member by name or username and select your
                relationship.
              </p>

              {familyError && (
                <div className="flex items-center gap-2 rounded-xl bg-red-500/10 p-3 text-xs font-medium text-red-600 dark:text-red-400">
                  <AlertCircle className="size-4 shrink-0" />
                  <span>{familyError}</span>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="family-username-modal"
                  className="text-xs font-semibold text-muted uppercase"
                >
                  Family Member Username *
                </label>
                <div className="relative">
                  <UserSearchBox
                    onSelect={(foundUser) =>
                      setSelected((prev) =>
                        prev.some((item) => item.user.uid === foundUser.uid)
                          ? prev
                          : [...prev, { user: foundUser }],
                      )
                    }
                  />
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {selected.length > 0 && (
                    <div className="w-full mt-3 flex flex-col gap-2">
                      {selected.map((item) => {
                        const relation =
                          familyType.find(
                            (relation) => relation.uid === item.user.uid,
                          )?.type || "";
                        return (
                          <div
                            key={item.user.uid}
                            className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-border bg-primary/5 p-3 sm:flex-nowrap"
                          >
                            {/* Avatar */}
                            {item.user.photoURL ? (
                              <Image
                                src={item.user.photoURL}
                                alt={item.user.name || "User"}
                                width={40}
                                height={40}
                                className="size-10 shrink-0 rounded-full object-cover"
                              />
                            ) : (
                              <div className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/20 text-sm font-bold text-primary">
                                {item.user.name?.[0]?.toUpperCase() || "V"}
                              </div>
                            )}

                            {/* User Info */}
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-foreground">
                                {item.user.name || "Unknown User"}
                              </p>

                              {item.user.username && (
                                <p className="truncate text-xs text-muted-foreground">
                                  @{item.user.username}
                                </p>
                              )}
                            </div>

                            {/* Relationship */}
                            <div className="relative w-full sm:w-44">
                              <select
                                value={relation}
                                onChange={(e) => {
                                  const type = e.target.value;

                                  setFamilyType((previous) => {
                                    const exists = previous.some(
                                      (relation) =>
                                        relation.uid === item.user.uid,
                                    );

                                    if (exists) {
                                      return previous.map((relation) =>
                                        relation.uid === item.user.uid
                                          ? { ...relation, type }
                                          : relation,
                                      );
                                    }

                                    return [
                                      ...previous,
                                      { uid: item.user.uid, type },
                                    ];
                                  });
                                }}
                                className="h-10 w-full appearance-none rounded-xl border border-border bg-background px-3 pr-10 text-sm font-medium text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                              >
                                <option value="">Relationship *</option>
                                <option value="parent">Parent</option>
                                <option value="child">Child</option>
                                <option value="sibling">Sibling</option>
                                <option value="spouse">Spouse</option>
                                <option value="grandparent">Grandparent</option>
                                <option value="grandchild">Grandchild</option>
                              </select>

                              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                            </div>

                            {/* Remove */}
                            <button
                              type="button"
                              onClick={() => {
                                setSelected((previous) =>
                                  previous.filter(
                                    (selectedItem) =>
                                      selectedItem.user.uid !== item.user.uid,
                                  ),
                                );

                                setFamilyType((previous) =>
                                  previous.filter(
                                    (relation) =>
                                      relation.uid !== item.user.uid,
                                  ),
                                );
                              }}
                              className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-red-500/10 hover:text-red-500"
                              aria-label={`Remove ${item.user.name || "user"}`}
                            >
                              <X className="size-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-2 flex justify-end gap-2.5 border-t border-border/60 pt-4">
                <button
                  type="button"
                  onClick={() => setIsAddFamilyOpen(false)}
                  className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-accent"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addingFamily || selected.length === 0}
                  className="rounded-xl cursor-pointer bg-primary px-5 py-2 text-xs font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
                >
                  {addingFamily ? "Linking…" : "Link Member"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= SHARE PROFILE MODAL ================= */}
      {isShareModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => setIsShareModalOpen(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-modal-title"
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <div className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
                  <Share2 className="size-4" aria-hidden="true" />
                </div>
                <h3
                  id="share-modal-title"
                  className="text-base font-bold text-foreground"
                >
                  Share Public Profile
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsShareModalOpen(false)}
                aria-label="Close share dialog"
                className="rounded-lg p-1 text-muted hover:bg-accent hover:text-foreground"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 flex flex-col gap-4">
              <p className="text-xs leading-relaxed text-muted">
                Anyone with this link can view your public profile on Vitality.
              </p>

              {/* Link Box */}
              <div className="flex items-center gap-2 rounded-xl border border-border bg-background p-2">
                <div className="flex flex-1 items-center gap-2 overflow-hidden px-2">
                  <Link2
                    className="size-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <span className="truncate font-mono text-xs text-foreground">
                    {typeof window !== "undefined"
                      ? `${window.location.origin}${publicProfilePath}`
                      : publicProfilePath}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyPublicLink}
                  aria-label="Copy public profile link"
                  className="flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground transition hover:opacity-90 active:scale-95"
                >
                  {copiedLink ? (
                    <>
                      <Check className="size-3.5" aria-hidden="true" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              {/* Actions */}
              <div className="flex flex-col items-center gap-2.5 pt-2 sm:flex-row">
                <Link
                  href={publicProfilePath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full flex-1 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface py-2.5 text-xs font-semibold text-foreground transition hover:bg-accent"
                >
                  <ExternalLink
                    className="size-3.5 text-primary"
                    aria-hidden="true"
                  />
                  Preview Public Profile
                </Link>

                {typeof navigator !== "undefined" && navigator.share && (
                  <button
                    type="button"
                    onClick={() => {
                      const fullUrl = `${window.location.origin}${publicProfilePath}`;
                      navigator
                        .share({
                          title: `${profile.name}'s Vitality Profile`,
                          text: `View ${profile.name}'s verified profile on Vitality Health:`,
                          url: fullUrl,
                        })
                        .catch(() => {});
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-4 py-2.5 text-xs font-bold text-primary transition hover:bg-primary hover:text-white sm:w-auto"
                  >
                    <Share2 className="size-3.5" aria-hidden="true" />
                    Share via Device
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= SIGN OUT CONFIRMATION MODAL ================= */}
      {isSignOutModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => setIsSignOutModalOpen(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="signout-title"
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-2xl"
          >
            <div className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-red-500/10 text-red-500">
              <LogOut className="size-6" />
            </div>

            <h3
              id="signout-title"
              className="text-lg font-bold text-foreground"
            >
              Sign out of Vitality?
            </h3>
            <p className="mt-1 text-xs text-muted">
              You will need to sign back in to access your health records and
              saved health measurements.
            </p>

            <div className="mt-6 flex justify-center gap-3">
              <button
                type="button"
                onClick={() => setIsSignOutModalOpen(false)}
                className="flex-1 rounded-xl border border-border bg-background py-2.5 text-xs font-semibold text-foreground transition hover:bg-accent"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="flex-1 rounded-xl bg-red-600 py-2.5 text-xs font-bold text-white shadow-md transition hover:bg-red-700"
              >
                Yes, Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeletePostId)}
        title="Delete post"
        message="Delete this post permanently? This cannot be undone."
        confirmLabel="Delete post"
        busy={deletingPost}
        onConfirm={executeDeletePost}
        onCancel={() => setConfirmDeletePostId(null)}
      />

      {/* Navigation (Left Sidebar on Desktop, Bottom Pill on Mobile) */}
      <BottomNav />
    </div>
  );
}
