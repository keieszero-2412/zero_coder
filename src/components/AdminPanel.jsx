import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../config/firebase';
import { collection, query, where, getDocs, doc, setDoc, deleteDoc, updateDoc, onSnapshot, writeBatch } from 'firebase/firestore';
import { X, Check, Trash2, Mail, MessageSquare, ImageIcon, Settings, Shield, Database, Send, User, FileText } from 'lucide-react';
import { useNotification } from '../context/NotificationContext';
import { useAuth } from '../context/AuthContext';
import { imageStorage, isImagesConfigured } from '../utils/imageService';
import { basicAccessEnabled, SOLE_ADMIN_UID, SOLE_ADMIN_EMAIL } from '../utils/accessPolicy';
import { AdminPdfManager } from './database/AdminPdfManager';
import '../index.css';

const TabButton = ({ label, icon: Icon, active, badge, onClick }) => (
  <button
    onClick={onClick}
    style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '0.75rem 1.5rem',
      backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
      border: 'none',
      borderRight: active ? '3px solid var(--accent-primary)' : '3px solid transparent',
      color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
      cursor: 'pointer',
      textAlign: 'left',
      transition: 'all 0.2s',
      fontWeight: active ? 600 : 500
    }}
    onMouseOver={(e) => {
      if (!active) {
        e.currentTarget.style.backgroundColor = 'var(--bg-surface)';
        e.currentTarget.style.color = 'var(--text-primary)';
      }
    }}
    onMouseOut={(e) => {
      if (!active) {
        e.currentTarget.style.backgroundColor = 'transparent';
        e.currentTarget.style.color = 'var(--text-secondary)';
      }
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
      <Icon size={18} />
      <span>{label}</span>
    </div>
    {badge > 0 && (
      <span style={{ 
        backgroundColor: active ? 'var(--accent-primary)' : 'var(--bg-surface-elevated)', 
        color: active ? 'var(--text-on-accent)' : 'var(--text-primary)', 
        fontSize: '0.75rem', padding: '0.1rem 0.5rem', borderRadius: '99px', fontWeight: 600
      }}>
        {badge}
      </span>
    )}
  </button>
);

export function AdminPanel({ onClose }) {
  const { currentUser } = useAuth();
  const isSoleAdmin = currentUser?.uid === SOLE_ADMIN_UID && currentUser?.role === 'Admin';
  const isVerifiedSoleAdmin = isSoleAdmin && currentUser?.adminClaimVerified === true;
  const { showToast, showConfirm } = useNotification();
  const [activeTab, setActiveTab] = useState('requests');
  const [accessRequests, setAccessRequests] = useState([]);
  const [feedbacks, setFeedbacks] = useState([]);
  const [loading, setLoading] = useState(true);

  const [bypassAuth, setBypassAuth] = useState(false);
  const [isMigrating, setIsMigrating] = useState(false);
  const [changeCodeEmail, setChangeCodeEmail] = useState('');
  const [changeCodeValue, setChangeCodeValue] = useState('Gray');
  const [isChangingCode, setIsChangingCode] = useState(false);

  const handleMigrateData = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    showConfirm(`Are you sure you want to migrate problems from ${file.name} to Firestore? This will replace all existing problems.`, async () => {
      setIsMigrating(true);
      try {
        const text = await file.text();
        const backupProblems = JSON.parse(text);
        
        if (!Array.isArray(backupProblems)) {
          throw new Error("Invalid JSON format. Expected an array of problems.");
        }

        // Clear existing problems first to remove deleted ones
        const { collection, getDocs, deleteDoc } = await import('firebase/firestore');
        const problemsRef = collection(db, 'problems');
        const snapshot = await getDocs(problemsRef);
        for (const document of snapshot.docs) {
          await deleteDoc(doc(db, 'problems', document.id));
        }

        let index = 0;
        for (const p of backupProblems) {
          await setDoc(doc(db, 'problems', p.id.toString()), { ...p, order: index });
          index++;
        }
        localStorage.removeItem('cached_problems');
        showToast(`Successfully migrated ${backupProblems.length} problems! Please refresh the page to see changes.`, "success");
      } catch (err) {
        console.error("Migration failed:", err);
        showToast("Error migrating data: " + err.message, "error");
      } finally {
        setIsMigrating(false);
      }
    });
    // Reset file input
    event.target.value = null;
  };
  const [selectedImage, setSelectedImage] = useState(null);
  const [replyDrafts, setReplyDrafts] = useState({});

  useEffect(() => () => {
    if (typeof selectedImage === 'string' && selectedImage.startsWith('blob:')) {
      URL.revokeObjectURL(selectedImage);
    }
  }, [selectedImage]);

  const openImagePreview = (url) => {
    if (typeof selectedImage === 'string' && selectedImage.startsWith('blob:') && selectedImage !== url) {
      URL.revokeObjectURL(selectedImage);
    }
    setSelectedImage(url);
  };

  const closeSelectedImage = () => {
    if (typeof selectedImage === 'string' && selectedImage.startsWith('blob:')) {
      URL.revokeObjectURL(selectedImage);
    }
    setSelectedImage(null);
  };

  const handleViewAdminImage = async (imageId, ownerUid) => {
    try {
      if (!isImagesConfigured()) {
        showToast('Cloudflare R2 storage is not configured yet.', 'error');
        return;
      }
      const preview = await imageStorage.preview({ id: imageId, ownerUid, feature: 'feedback' });
      openImagePreview(preview.url);
    } catch (err) {
      showToast(err.message || 'Failed to load screenshot preview from R2.', 'error');
    }
  };

  const handleSendReply = async (feedbackId) => {
    const replyText = replyDrafts[feedbackId]?.trim();
    if (!replyText) return;
    try {
      const fb = feedbacks.find(f => f.id === feedbackId);
      const existingReplies = Array.isArray(fb?.replies) ? fb.replies : [];
      let initialReplies = [...existingReplies];
      if (initialReplies.length === 0 && fb?.adminReply) {
        initialReplies.push({
          sender: 'admin',
          senderName: 'Admin',
          text: fb.adminReply,
          createdAt: fb.repliedAt || fb.resolvedAt || new Date()
        });
      }

      const newReply = {
        sender: 'admin',
        senderName: 'Admin',
        text: replyText,
        createdAt: new Date()
      };

      const updatedReplies = [...initialReplies, newReply];

      await setDoc(doc(db, 'feedbacks', feedbackId), {
        replies: updatedReplies,
        adminReply: replyText,
        repliedAt: new Date(),
        updatedAt: new Date(),
        status: 'replied'
      }, { merge: true });

      setReplyDrafts(prev => {
        const next = { ...prev };
        delete next[feedbackId];
        return next;
      });
      showToast("Reply sent successfully!", "success");
    } catch (err) {
      console.error("Failed to send reply:", err);
      showToast("Error sending reply.", "error");
    }
  };

  const handleResolveFeedback = async (feedbackId) => {
    const replyText = replyDrafts[feedbackId]?.trim();
    const adminReply = replyText || 'Vấn đề của bạn đã được Admin kiểm tra và xử lý thành công.';
    
    try {
      const fb = feedbacks.find(f => f.id === feedbackId);
      const existingReplies = Array.isArray(fb?.replies) ? fb.replies : [];
      let initialReplies = [...existingReplies];
      if (initialReplies.length === 0 && fb?.adminReply) {
        initialReplies.push({
          sender: 'admin',
          senderName: 'Admin',
          text: fb.adminReply,
          createdAt: fb.repliedAt || fb.resolvedAt || new Date()
        });
      }

      if (replyText) {
        initialReplies.push({
          sender: 'admin',
          senderName: 'Admin',
          text: replyText,
          createdAt: new Date()
        });
      }

      await setDoc(doc(db, 'feedbacks', feedbackId), {
        replies: initialReplies,
        adminReply: adminReply,
        resolvedAt: new Date(),
        updatedAt: new Date(),
        status: 'resolved'
      }, { merge: true });

      setReplyDrafts(prev => {
        const next = { ...prev };
        delete next[feedbackId];
        return next;
      });
      showToast("Feedback marked as resolved!", "success");
    } catch (err) {
      console.error("Failed to resolve feedback:", err);
      showToast("Error resolving feedback.", "error");
    }
  };

  useEffect(() => {
    if (!isSoleAdmin) {
      setLoading(false);
      return undefined;
    }

    const qAccess = query(collection(db, 'access_requests'), where('status', '==', 'pending'));
    const unsubscribeAccess = onSnapshot(qAccess, (snapshot) => {
      const reqs = [];
      snapshot.forEach((docSnap) => {
        reqs.push({ id: docSnap.id, ...docSnap.data() });
      });
      const reqTime = (r) => (r.requestedAt?.toMillis ? r.requestedAt.toMillis() : (r.requestedAt ? new Date(r.requestedAt).getTime() || 0 : 0));
      reqs.sort((a, b) => reqTime(b) - reqTime(a));
      setAccessRequests(reqs);
    });


    const qFeedback = collection(db, 'feedbacks');
    const unsubscribeFeedback = onSnapshot(qFeedback, (snapshot) => {
      const fbList = [];
      snapshot.forEach((doc) => {
        fbList.push({ id: doc.id, ...doc.data() });
      });
      fbList.sort((a, b) => {
        const timeA = a.updatedAt?.toMillis ? a.updatedAt.toMillis() : (a.createdAt?.toMillis ? a.createdAt.toMillis() : 0);
        const timeB = b.updatedAt?.toMillis ? b.updatedAt.toMillis() : (b.createdAt?.toMillis ? b.createdAt.toMillis() : 0);
        return timeB - timeA;
      });
      setFeedbacks(fbList);
      setLoading(false);
    }, (error) => {
      console.error("Error fetching feedbacks:", error);
      setLoading(false); // Ensure loading stops on error
    });

    let canonicalAuthDoc = null;
    let legacyBypassDoc = null;
    const syncBypassState = () => {
      setBypassAuth(basicAccessEnabled(canonicalAuthDoc, legacyBypassDoc));
    };

    const unsubscribeCanonicalSettings = onSnapshot(doc(db, 'settings', 'auth'), (docSnap) => {
      canonicalAuthDoc = docSnap.exists() ? docSnap.data() : null;
      syncBypassState();
    }, () => {
      canonicalAuthDoc = null;
      syncBypassState();
    });

    const unsubscribeSettings = onSnapshot(doc(db, 'authorized_emails', 'bypass@zerocoder.admin'), (docSnap) => {
      legacyBypassDoc = docSnap.exists() ? docSnap.data() : null;
      syncBypassState();
    }, () => {
      legacyBypassDoc = null;
      syncBypassState();
    });

    return () => {
      unsubscribeAccess();
      unsubscribeFeedback();
      unsubscribeCanonicalSettings();
      unsubscribeSettings();
    };
  }, [isSoleAdmin]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleApprove = async (email, requestId, requestedCode = 'Gray', requestUid = null) => {
    try {
      const normalizedEmail = (email || '').trim().toLowerCase();
      if (!['Gray', 'Blue'].includes(requestedCode) || normalizedEmail === SOLE_ADMIN_EMAIL || requestUid === SOLE_ADMIN_UID) {
        showToast("Invalid access grant target or code.", "error");
        return;
      }
      // Authorize email globally with the requested code
      if (normalizedEmail) {
        await setDoc(doc(db, 'authorized_emails', normalizedEmail), {
          addedAt: new Date(),
          addedBy: 'Admin (Request Approval)',
          code: requestedCode
        });
      }

      // 1. Resolve matching UID(s) from requestUid / non-email requestId / users email query
      const targetUids = new Set();
      if (requestUid) targetUids.add(requestUid);
      if (requestId && !requestId.includes('@')) targetUids.add(requestId);

      if (normalizedEmail) {
        const usersRef = collection(db, 'users');
        const emailCandidates = [...new Set([String(email || '').trim(), normalizedEmail].filter(Boolean))];
        const snaps = await Promise.all(
          emailCandidates.map((candidate) => getDocs(query(usersRef, where('email', '==', candidate))))
        );
        for (const querySnapshot of snaps) {
          for (const userDoc of querySnapshot.docs) {
            targetUids.add(userDoc.id);
          }
        }
      }

      for (const uid of targetUids) {
        try {
          await updateDoc(doc(db, 'users', uid), {
            colorCode: requestedCode
          });
        } catch {
          // User profile may not exist yet; authoritative grant still lands in user_access/{uid}
        }
        await setDoc(doc(db, 'user_access', uid), {
          code: requestedCode,
          accessCode: requestedCode,
          updatedAt: new Date(),
          updatedBy: 'Admin (Request Approval)'
        }, { merge: true });
      }

      // 2. Delete the request
      await deleteDoc(doc(db, 'access_requests', requestId));
      showToast(`Request approved. User granted ${requestedCode} code.`, "success");
    } catch (err) {
      console.error("Failed to approve:", err);
      showToast("Error approving request.", "error");
    }
  };

  const handleRejectRequest = (requestId) => {
    showConfirm("Are you sure you want to reject this request? The user will be notified.", async () => {
      try {
        await updateDoc(doc(db, 'access_requests', requestId), { status: 'rejected' });
        showToast("Request rejected.", "info");
      } catch (err) {
        console.error("Failed to reject:", err);
        showToast("Error rejecting request.", "error");
      }
    });
  };

  const handleDeleteRequest = (requestId) => {
    showConfirm("Are you sure you want to delete this request without notifying the user?", async () => {
      try {
        await deleteDoc(doc(db, 'access_requests', requestId));
        showToast("Request deleted.", "info");
      } catch (err) {
        console.error("Failed to delete:", err);
        showToast("Error deleting request.", "error");
      }
    });
  };


  const handleDeleteFeedback = (feedbackId) => {
    showConfirm("Delete this feedback?", async () => {
      try {
        await deleteDoc(doc(db, 'feedbacks', feedbackId));
        showToast("Feedback deleted.", "info");
      } catch (err) {
        console.error("Failed to delete feedback:", err);
        if (err?.code === 'permission-denied') {
          showToast("Deleting feedback is disabled by security rules to preserve attachment references.", "warning");
        } else {
          showToast("Error deleting feedback.", "error");
        }
      }
    });
  };

  const toggleBypass = async () => {
    try {
      const nextValue = !bypassAuth;
      // Atomic batch update so settings/auth and bypass@zerocoder.admin stay synced on canonical bypassGrayCode.
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'settings', 'auth'),
        { schemaVersion: 2, bypassGrayCode: nextValue, updatedAt: new Date() },
        { merge: true }
      );
      batch.set(
        doc(db, 'authorized_emails', 'bypass@zerocoder.admin'),
        { bypassGrayCode: nextValue },
        { merge: true }
      );
      await batch.commit();
      showToast(bypassAuth ? "GrayCode bypass disabled." : "GrayCode bypass enabled.", "info");
    } catch (err) {
      console.error("Failed to toggle bypass:", err);
      showToast("Error toggling bypass: " + err.message, "error");
    }
  };

  const handleChangeUserCode = async (e) => {
    e.preventDefault();
    if (!changeCodeEmail.trim()) return;
    setIsChangingCode(true);
    try {
      const rawEmail = changeCodeEmail.trim();
      const emailLower = rawEmail.toLowerCase();
      if (!['Gray', 'Blue', 'Red'].includes(changeCodeValue) || emailLower === SOLE_ADMIN_EMAIL) {
        showToast("Invalid access grant target or code.", "error");
        return;
      }
      
      // 1. Authorize email globally so they can log in if they are new
      await setDoc(doc(db, 'authorized_emails', emailLower), {
        addedAt: new Date(),
        addedBy: 'Admin (Code Change/Grant)',
        code: changeCodeValue
      });

      // 2. Update existing user in 'users' and authoritative 'user_access/{uid}' collection
      const usersRef = collection(db, 'users');
      const emailCandidates = [...new Set([rawEmail, emailLower].filter(Boolean))];
      const snaps = await Promise.all(
        emailCandidates.map((candidate) => getDocs(query(usersRef, where('email', '==', candidate))))
      );
      const matchedUids = new Set();
      for (const snap of snaps) {
        for (const userDoc of snap.docs) {
          matchedUids.add(userDoc.id);
        }
      }

      for (const uid of matchedUids) {
        await updateDoc(doc(db, 'users', uid), {
          colorCode: changeCodeValue
        });
        await setDoc(doc(db, 'user_access', uid), {
          code: changeCodeValue,
          accessCode: changeCodeValue,
          updatedAt: new Date(),
          updatedBy: 'Admin (Code Change/Grant)'
        }, { merge: true });
      }

      showToast(`Granted access and set code to ${changeCodeValue} for ${emailLower}.`, "success");
      setChangeCodeEmail('');
    } catch (err) {
      console.error("Failed to change user code:", err);
      showToast("Error changing user code: " + err.message, "error");
    } finally {
      setIsChangingCode(false);
    }
  };

  if (!isSoleAdmin) return null;

  return createPortal(
    <div 
      style={{
        position: 'fixed',
        top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '1rem'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div 
        className="glass-panel" 
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-panel-title"
        style={{
          width: '100%',
          maxWidth: '900px',
          height: '85vh',
          display: 'flex',
          borderRadius: 'var(--radius-lg)',
          overflow: 'hidden',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
          backdropFilter: 'none',
          WebkitBackdropFilter: 'none'
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Sidebar */}
        <div style={{
          width: '240px',
          backgroundColor: 'var(--bg-surface-elevated)',
          borderRight: '1px solid var(--border-color)',
          display: 'flex',
          flexDirection: 'column'
        }}>
          <div 
            id="admin-panel-title"
            style={{
              padding: '1.5rem',
              borderBottom: '1px solid var(--border-color)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              fontWeight: 700,
              fontSize: '1.1rem',
              color: 'var(--text-primary)'
            }}
          >
            <Shield size={22} color="var(--accent-primary)" />
            Admin Panel
          </div>
          <div className="smooth-scroll" style={{ padding: '1rem 0', flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
            <TabButton 
              label="Access Requests" icon={Mail} 
              active={activeTab === 'requests'} badge={accessRequests.length}
              onClick={() => setActiveTab('requests')}
            />
            <TabButton 
              label="User Feedbacks" icon={MessageSquare} 
              active={activeTab === 'feedbacks'} 
              badge={feedbacks.filter(f => f.status === 'new' || f.status === 'user_replied').length}
              onClick={() => setActiveTab('feedbacks')}
            />
            <TabButton 
              label="Global Settings" icon={Settings} 
              active={activeTab === 'settings'}
              onClick={() => setActiveTab('settings')}
            />
            <TabButton 
              label="Database" icon={Database} 
              active={activeTab === 'database'}
              onClick={() => setActiveTab('database')}
            />
            {isVerifiedSoleAdmin && (
              <TabButton 
                label="Database PDFs" icon={FileText} 
                active={activeTab === 'database-pdfs'}
                onClick={() => setActiveTab('database-pdfs')}
              />
            )}
          </div>
        </div>

        {/* Main Content Area */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-base)' }}>
          {/* Header */}
          <div style={{
            padding: '1.25rem 2rem',
            borderBottom: '1px solid var(--border-color)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: 'var(--bg-surface)'
          }}>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {activeTab === 'requests' && 'Access Requests'}
              {activeTab === 'feedbacks' && 'User Feedbacks'}
              {activeTab === 'settings' && 'Global Settings'}
              {activeTab === 'database' && 'Database Migration'}
              {activeTab === 'database-pdfs' && 'Database PDFs'}
            </h2>
            <button 
              onClick={onClose}
              aria-label="Close Admin Panel"
              style={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-color)', color: 'var(--text-secondary)', cursor: 'pointer', borderRadius: '50%', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.2s' }}
              onMouseOver={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-highlight)'; e.currentTarget.style.color = 'var(--text-primary)'; }}
              onMouseOut={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-surface-elevated)'; e.currentTarget.style.color = 'var(--text-secondary)'; }}
            >
              <X size={18} />
            </button>
          </div>

          {/* Tab Content */}
          <div className="smooth-scroll" style={{ flex: 1, overflowY: 'auto', padding: '2rem' }}>
            {loading ? (
              <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem' }}>
                <p style={{ color: 'var(--text-secondary)' }}>Loading...</p>
              </div>
            ) : (
              <div className="tab-content-anim" style={{ animation: 'fadeIn 0.3s ease-out' }}>
                
                {/* DATABASE PDFS TAB */}
                {activeTab === 'database-pdfs' && isVerifiedSoleAdmin && (
                  <AdminPdfManager />
                )}

                {/* DATABASE TAB */}
                {activeTab === 'database' && (
                  <div style={{ padding: '1.5rem', backgroundColor: 'var(--bg-surface-elevated)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
                    <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>Migrate Problems to Firestore</h3>
                    <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
                      Upload the <code>problems.json</code> backup file from the <code>admin_backups</code> directory to seed the Firestore database.
                    </p>
                    
                    <label 
                      className="button-primary"
                      style={{ padding: '0.75rem 1.5rem', display: 'inline-flex', alignItems: 'center', gap: '0.5rem', cursor: isMigrating ? 'not-allowed' : 'pointer', opacity: isMigrating ? 0.7 : 1 }}
                    >
                      <Database size={18} />
                      {isMigrating ? 'Migrating...' : 'Select problems.json to Seed DB'}
                      <input 
                        type="file" 
                        accept=".json" 
                        onChange={handleMigrateData} 
                        disabled={isMigrating} 
                        style={{ display: 'none' }} 
                      />
                    </label>
                  </div>
                )}

                {/* SETTINGS TAB */}
                {activeTab === 'settings' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
                    <div style={{ padding: '1.5rem', backgroundColor: 'var(--bg-surface-elevated)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
                      <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>Global Access Control</h3>
                      <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>Control whether users need manual approval to access the platform.</p>
                      
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1rem', backgroundColor: 'var(--bg-base)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
                        <div>
                          <div style={{ fontWeight: 500, color: 'var(--text-primary)' }}>Bypass Request Access (GrayCode)</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginTop: '0.25rem' }}>Auto accept ungranted emails at GrayCode level only (never grants BlueCode)</div>
                        </div>
                        <button 
                          onClick={toggleBypass}
                          style={{
                            padding: '0.5rem 1rem',
                            backgroundColor: bypassAuth ? 'rgba(34, 197, 94, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                            color: bypassAuth ? '#22c55e' : 'var(--error)',
                            border: '1px solid',
                            borderColor: bypassAuth ? 'rgba(34, 197, 94, 0.2)' : 'rgba(239, 68, 68, 0.2)',
                            borderRadius: 'var(--radius-md)',
                            cursor: 'pointer',
                            fontWeight: 600,
                            width: '80px',
                            textAlign: 'center'
                          }}
                        >
                          {bypassAuth ? 'ON' : 'OFF'}
                        </button>
                      </div>
                    </div>



                    <div style={{ padding: '1.5rem', backgroundColor: 'var(--bg-surface-elevated)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
                      <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>Grant Access / Change Code</h3>
                      <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>Grant access to new users or change the access code for existing users by email.</p>
                      
                      <form onSubmit={handleChangeUserCode} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        <input 
                          type="email" 
                          value={changeCodeEmail}
                          onChange={(e) => setChangeCodeEmail(e.target.value)}
                          placeholder="Enter user email..."
                          style={{ flex: 1, minWidth: '180px', padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', outline: 'none' }}
                          required
                        />
                        <select
                          value={changeCodeValue}
                          onChange={(e) => setChangeCodeValue(e.target.value)}
                          style={{ padding: '0.75rem 1rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)', outline: 'none', cursor: 'pointer', fontWeight: 500 }}
                        >
                          <option value="Blue">Blue</option>
                          <option value="Gray">Gray</option>
                          <option value="Red">Red</option>
                        </select>
                        <button 
                          type="submit" 
                          className="button-primary" 
                          style={{ padding: '0.75rem 1.5rem', opacity: isChangingCode ? 0.7 : 1 }}
                          disabled={isChangingCode}
                        >
                          <Check size={18} />
                          Apply
                        </button>
                      </form>
                    </div>
                  </div>
                )}

                {/* ACCESS REQUESTS TAB */}
                {activeTab === 'requests' && (
                  <div>
                    {accessRequests.length === 0 ? (
                      <div style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '4rem 0' }}>
                        <Check size={48} style={{ opacity: 0.2, margin: '0 auto 1rem auto' }} />
                        <p style={{ fontSize: '1rem' }}>No pending access requests.</p>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                        {accessRequests.map(req => (
                          <div key={req.id} style={{
                            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                            padding: '1.25rem', backgroundColor: 'var(--bg-surface-elevated)',
                            borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)'
                          }}>
                            <div>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{req.email}</div>
                              <div style={{ fontSize: '0.85rem', color: (req.requestedCode || 'Gray') === 'Blue' ? '#3b82f6' : 'var(--text-secondary)', marginTop: '0.25rem', fontWeight: 500 }}>
                                Requested: {req.requestedCode || 'Gray'} Code
                              </div>
                              <div style={{ fontSize: '0.85rem', color: 'var(--text-tertiary)', marginTop: '0.25rem' }}>
                                {req.requestedAt?.toMillis
                                  ? new Date(req.requestedAt.toMillis()).toLocaleString()
                                  : (req.requestedAt ? new Date(req.requestedAt).toLocaleString() : 'Just now')}
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                              <button 
                                onClick={() => handleDeleteRequest(req.id)}
                                style={{
                                  padding: '0.6rem', backgroundColor: 'transparent', color: 'var(--text-tertiary)',
                                  border: 'none', borderRadius: 'var(--radius-sm)', cursor: 'pointer', display: 'flex', alignItems: 'center'
                                }}
                                onMouseOver={(e) => { e.currentTarget.style.color = 'var(--error)'; e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.1)'; }}
                                onMouseOut={(e) => { e.currentTarget.style.color = 'var(--text-tertiary)'; e.currentTarget.style.backgroundColor = 'transparent'; }}
                                title="Delete Silently"
                              >
                                <Trash2 size={18} />
                              </button>
                              <button 
                                onClick={() => handleRejectRequest(req.id)}
                                style={{
                                  padding: '0.6rem 1rem', backgroundColor: 'rgba(239, 68, 68, 0.1)', color: 'var(--error)',
                                  border: 'none', borderRadius: 'var(--radius-sm)', cursor: 'pointer', fontWeight: 600
                                }}
                              >
                                Reject
                              </button>
                              <button 
                                onClick={() => handleApprove(req.email, req.id, req.requestedCode || 'Gray', req.uid || null)}
                                className="button-primary"
                                style={{ padding: '0.6rem 1.25rem' }}
                              >
                                Approve
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}


                {/* FEEDBACKS TAB */}
                {activeTab === 'feedbacks' && (
                  <div>
                    {feedbacks.length === 0 ? (
                      <div style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '4rem 0' }}>
                        <MessageSquare size={48} style={{ opacity: 0.2, margin: '0 auto 1rem auto' }} />
                        <p style={{ fontSize: '1rem' }}>No feedback received yet.</p>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                        {feedbacks.map(fb => (
                          <div key={fb.id} style={{
                            display: 'flex', flexDirection: 'column', gap: '1rem', padding: '1.25rem',
                            backgroundColor: 'var(--bg-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)',
                          }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                  <span style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '1.05rem' }}>
                                    {fb.username || fb.email}
                                  </span>
                                  {fb.status === 'new' && (
                                    <span style={{ backgroundColor: 'color-mix(in srgb, #eab308 15%, transparent)', color: '#eab308', padding: '0.15rem 0.6rem', borderRadius: '1rem', fontSize: '0.75rem', fontWeight: 600 }}>
                                      Pending
                                    </span>
                                  )}
                                  {fb.status === 'user_replied' && (
                                    <span style={{ backgroundColor: 'color-mix(in srgb, #3b82f6 15%, transparent)', color: '#3b82f6', padding: '0.15rem 0.6rem', borderRadius: '1rem', fontSize: '0.75rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#3b82f6' }} />
                                      User Replied
                                    </span>
                                  )}
                                  {fb.status === 'replied' && (
                                    <span style={{ backgroundColor: 'color-mix(in srgb, var(--accent-primary) 15%, transparent)', color: 'var(--accent-primary)', padding: '0.15rem 0.6rem', borderRadius: '1rem', fontSize: '0.75rem', fontWeight: 600 }}>
                                      Replied
                                    </span>
                                  )}
                                  {fb.status === 'resolved' && (
                                    <span style={{ backgroundColor: 'color-mix(in srgb, #10b981 15%, transparent)', color: '#10b981', padding: '0.15rem 0.6rem', borderRadius: '1rem', fontSize: '0.75rem', fontWeight: 600 }}>
                                      Resolved
                                    </span>
                                  )}
                                </div>
                                <div style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', marginTop: '0.25rem' }}>
                                  {fb.createdAt ? new Date(fb.createdAt.toMillis ? fb.createdAt.toMillis() : fb.createdAt).toLocaleString() : 'Just now'}
                                </div>
                              </div>
                              <button 
                                onClick={() => handleDeleteFeedback(fb.id)}
                                style={{ padding: '0.5rem', backgroundColor: 'transparent', color: 'var(--text-tertiary)', border: 'none', borderRadius: 'var(--radius-sm)', cursor: 'pointer' }}
                                onMouseOver={(e) => { e.currentTarget.style.color = 'var(--error)'; e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.1)'; }}
                                onMouseOut={(e) => { e.currentTarget.style.color = 'var(--text-tertiary)'; e.currentTarget.style.backgroundColor = 'transparent'; }}
                                title="Delete Feedback"
                              >
                                <Trash2 size={18} />
                              </button>
                            </div>
                            
                            <div style={{ 
                              fontSize: '0.9rem', color: 'var(--text-primary)', backgroundColor: 'var(--bg-base)', 
                              padding: '1rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)',
                              whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.6
                            }}>
                              {fb.description}
                            </div>

                            {((fb.imageUrls && fb.imageUrls.length > 0) || (fb.imageIds && fb.imageIds.length > 0) || fb.imageUrl) ? (() => {
                              const hasVerifiedR2Migration = fb.imageMigration?.status === 'verified' && fb.imageIds?.length > 0 && isImagesConfigured();
                              const legacyUrls = hasVerifiedR2Migration ? [] : (fb.imageUrls?.length > 0 ? fb.imageUrls : (fb.imageUrl ? [fb.imageUrl] : []));
                              return (
                                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                                  {legacyUrls.map((url, i) => (
                                    <button key={`legacy-${i}`} onClick={() => openImagePreview(url)} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--accent-primary)', border: '1px solid var(--accent-primary)', cursor: 'pointer', padding: '0.4rem 0.75rem', backgroundColor: 'transparent', borderRadius: 'var(--radius-sm)', transition: 'all 0.2s' }} onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'rgba(59, 130, 246, 0.1)'} onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}>
                                      <ImageIcon size={16} /> Screenshot {i + 1}
                                    </button>
                                  ))}
                                  {fb.imageIds?.map((id, i) => (
                                    <button key={`r2-${i}`} onClick={() => handleViewAdminImage(id, fb.userId)} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--accent-primary)', border: '1px solid var(--accent-primary)', cursor: 'pointer', padding: '0.4rem 0.75rem', backgroundColor: 'transparent', borderRadius: 'var(--radius-sm)', transition: 'all 0.2s' }} onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'rgba(59, 130, 246, 0.1)'} onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}>
                                      <ImageIcon size={16} /> Screenshot {i + 1} (R2)
                                    </button>
                                  ))}
                                </div>
                              );
                            })() : null}

                            {/* Thread Conversation */}
                            {(() => {
                              const thread = (Array.isArray(fb.replies) && fb.replies.length > 0)
                                ? fb.replies 
                                : (fb.adminReply ? [{
                                    sender: 'admin',
                                    senderName: 'Admin',
                                    text: fb.adminReply,
                                    createdAt: fb.repliedAt || fb.resolvedAt || null
                                  }] : []);

                              return (
                                <>
                                  {thread.length > 0 && (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginTop: '0.25rem' }}>
                                      {thread.map((msg, idx) => {
                                        const isAdmin = msg.sender === 'admin';
                                        const msgTime = msg.createdAt?.toDate 
                                          ? msg.createdAt.toDate().toLocaleString() 
                                          : (msg.createdAt ? new Date(msg.createdAt).toLocaleString() : '');

                                        return (
                                          <div 
                                            key={idx}
                                            style={{
                                              padding: '0.75rem 1rem',
                                              borderRadius: 'var(--radius-sm)',
                                              backgroundColor: isAdmin ? 'var(--bg-surface)' : 'var(--bg-base)',
                                              borderLeft: `4px solid ${isAdmin ? ((fb.status === 'resolved') ? '#10b981' : 'var(--accent-primary)') : '#3b82f6'}`,
                                              borderTop: '1px solid var(--border-color)',
                                              borderRight: '1px solid var(--border-color)',
                                              borderBottom: '1px solid var(--border-color)'
                                            }}
                                          >
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                                              <span style={{ 
                                                fontWeight: 600, 
                                                fontSize: '0.85rem',
                                                color: isAdmin ? ((fb.status === 'resolved') ? '#10b981' : 'var(--accent-primary)') : '#3b82f6',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '0.35rem'
                                              }}>
                                                {isAdmin ? <Shield size={13} /> : <User size={13} />}
                                                <span>{isAdmin ? 'Admin' : (msg.senderName || fb.username || fb.email || 'User')}</span>
                                              </span>
                                              {msgTime && (
                                                <span style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                                                  {msgTime}
                                                </span>
                                              )}
                                            </div>
                                            <div style={{ color: 'var(--text-primary)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '0.9rem', lineHeight: 1.5 }}>
                                              {msg.text}
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}

                                  {/* Admin Reply & Action Box */}
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.5rem' }}>
                                    <textarea
                                      placeholder={fb.status === 'resolved' 
                                        ? "Type a follow-up reply or message to user..." 
                                        : "Type a reply to the user..."}
                                      value={replyDrafts[fb.id] || ''}
                                      onChange={(e) => setReplyDrafts(prev => ({ ...prev, [fb.id]: e.target.value }))}
                                      style={{
                                        width: '100%', minHeight: '75px', padding: '0.75rem', borderRadius: 'var(--radius-sm)',
                                        border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)',
                                        resize: 'vertical', fontSize: '0.9rem', fontFamily: 'inherit', outline: 'none'
                                      }}
                                    />
                                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                                      <button
                                        onClick={() => handleSendReply(fb.id)}
                                        disabled={!replyDrafts[fb.id]?.trim()}
                                        className="button-secondary"
                                        style={{ 
                                          padding: '0.5rem 1rem',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '0.4rem',
                                          opacity: !replyDrafts[fb.id]?.trim() ? 0.5 : 1,
                                          cursor: !replyDrafts[fb.id]?.trim() ? 'not-allowed' : 'pointer'
                                        }}
                                      >
                                        <Send size={14} />
                                        <span>Send Reply</span>
                                      </button>
                                      {fb.status !== 'resolved' && (
                                        <button
                                          onClick={() => handleResolveFeedback(fb.id)}
                                          className="button-primary"
                                          style={{ padding: '0.5rem 1rem', backgroundColor: '#10b981', color: 'white' }}
                                        >
                                          Resolve
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </>
                              );
                            })()}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      
      {/* Image View Modal */}
      {selectedImage && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.85)', zIndex: 11000,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: '2rem'
        }} onClick={closeSelectedImage}>
          <img 
            src={selectedImage} 
            alt="Feedback Screenshot" 
            style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: '8px', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)' }} 
            onClick={(e) => e.stopPropagation()}
          />
          <button 
            onClick={closeSelectedImage}
            style={{ position: 'absolute', top: '2rem', right: '2rem', background: 'var(--bg-surface)', color: 'var(--text-primary)', border: 'none', borderRadius: '50%', width: '48px', height: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', transition: 'all 0.2s' }}
            onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-surface-highlight)'}
            onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-surface)'}
          >
            <X size={28} />
          </button>
        </div>
      )}
      <style dangerouslySetInnerHTML={{__html: `
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}} />
    </div>,
    document.body
  );
}
