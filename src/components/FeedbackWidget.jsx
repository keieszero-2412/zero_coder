import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { MessageSquare, X, Upload, Loader2, CheckCircle2, Plus, ArrowLeft, ImageIcon, Send, Shield, Pencil } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { db } from '../config/firebase';
import { collection, updateDoc, serverTimestamp, query, where, onSnapshot, doc, setDoc, writeBatch } from 'firebase/firestore';
import { imageStorage, isImagesConfigured } from '../utils/imageService';
import { adminContacts } from '../config/adminContacts';

function ContactZero() {
  const isVietnamese = /^vi(?:-|$)/i.test(globalThis.navigator?.language);
  const title = isVietnamese ? 'Liên hệ với Zero' : 'Contact Zero';

  return (
    <section className="zc-feedback-contact" lang={isVietnamese ? 'vi' : 'en'}>
      <h3>{title}</h3>
      {adminContacts.map(({ name, href }) => (
        <a
          key={name}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={isVietnamese
            ? `${title} qua ${name} (mở trong thẻ mới)`
            : `${title} on ${name} (opens in a new tab)`}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            {name === 'GitHub' ? (
              <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
            ) : (
              <path d="M22 12a10 10 0 1 0-11.56 9.88v-7H7.9V12h2.54V9.8c0-2.5 1.49-3.89 3.78-3.89 1.1 0 2.24.2 2.24.2v2.46H15.2c-1.24 0-1.63.77-1.63 1.56V12h2.77l-.45 2.88h-2.32v7A10 10 0 0 0 22 12Z" />
            )}
          </svg>
          {name}
        </a>
      ))}
    </section>
  );
}

export default function FeedbackWidget({ iconOnly = false }) {
  const { currentUser } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [viewMode, setViewMode] = useState('list'); // 'list' or 'form'
  const [myFeedbacks, setMyFeedbacks] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Form states
  const [description, setDescription] = useState('');
  const [editingFeedbackId, setEditingFeedbackId] = useState(null);
  const [imageFiles, setImageFiles] = useState([]);
  const [filePreviews, setFilePreviews] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [error, setError] = useState('');
  const [selectedImage, setSelectedImage] = useState(null);

  useEffect(() => {
    const urls = imageFiles.map((file) => URL.createObjectURL(file));
    setFilePreviews(urls);
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [imageFiles]);

  useEffect(() => () => {
    if (typeof selectedImage === 'string' && selectedImage.startsWith('blob:')) {
      URL.revokeObjectURL(selectedImage);
    }
  }, [selectedImage]);

  // User replies state
  const [userReplyDrafts, setUserReplyDrafts] = useState({});
  const [submittingReplyId, setSubmittingReplyId] = useState(null);

  useEffect(() => {
    if (!currentUser) return;
    
    // Fetch user's feedbacks. Note: client-side sorting to avoid composite index requirement
    const q = query(collection(db, 'feedbacks'), where('userId', '==', currentUser.uid));
    const unsub = onSnapshot(q, (snapshot) => {
      const fbs = [];
      let unread = 0;
      snapshot.forEach(document => {
        const data = document.data();
        fbs.push({ id: document.id, ...data });
        if (data.status === 'replied' || data.status === 'resolved') {
          unread++;
        }
      });
      fbs.sort((a, b) => {
        const timeA = a.updatedAt?.toMillis ? a.updatedAt.toMillis() : (a.createdAt?.toMillis ? a.createdAt.toMillis() : 0);
        const timeB = b.updatedAt?.toMillis ? b.updatedAt.toMillis() : (b.createdAt?.toMillis ? b.createdAt.toMillis() : 0);
        return timeB - timeA;
      });
      setMyFeedbacks(fbs);
      setUnreadCount(unread);
      
      // Auto-switch to form view if they have no past feedbacks
      if (fbs.length === 0 && !isOpen) {
        setViewMode('form');
      }
    });
    return () => unsub();
  }, [currentUser, isOpen]);

  // Keyboard Escape listener
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const handleSendUserReply = async (feedbackId) => {
    const text = userReplyDrafts[feedbackId]?.trim();
    if (!text) return;
    setSubmittingReplyId(feedbackId);
    try {
      const fb = myFeedbacks.find(f => f.id === feedbackId);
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
        sender: 'user',
        senderName: (currentUser.username || currentUser.displayName || currentUser.email?.split('@')[0] || 'You').slice(0, 80),
        text,
        createdAt: new Date()
      };

      const updatedReplies = [...initialReplies, newReply];

      await updateDoc(doc(db, 'feedbacks', feedbackId), {
        replies: updatedReplies,
        status: 'user_replied',
        updatedAt: serverTimestamp()
      });

      setUserReplyDrafts(prev => {
        const next = { ...prev };
        delete next[feedbackId];
        return next;
      });
    } catch (err) {
      console.error('Failed to send reply:', err);
    } finally {
      setSubmittingReplyId(null);
    }
  };

  const handleOpen = () => {
    setIsOpen(true);
    if (myFeedbacks.length > 0) {
      setViewMode('list');
      // Mark as read
      if (unreadCount > 0) {
        const batch = writeBatch(db);
        myFeedbacks.forEach(fb => {
          if (fb.status === 'replied' || fb.status === 'resolved') {
            const ref = doc(db, 'feedbacks', fb.id);
            batch.update(ref, { status: fb.status === 'resolved' ? 'resolved_read' : 'read' });
          }
        });
        batch.commit().catch(console.error);
      }
    } else {
      setEditingFeedbackId(null);
      setDescription('');
      setViewMode('form');
    }
  };

  if (!currentUser) return null;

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

  const handleImageChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      const newFiles = Array.from(e.target.files);
      const validFiles = newFiles.filter(file => {
        if (file.size > 5 * 1024 * 1024) {
          setError('Each image must be less than 5MB');
          return false;
        }
        return true;
      });
      setImageFiles(prev => [...prev, ...validFiles]);
      setError('');
    }
  };

  const handleViewImage = async (imageId, ownerUid) => {
    try {
      if (!isImagesConfigured()) {
        setError('Cloudflare R2 is not configured yet. Screenshot cannot be downloaded.');
        return;
      }
      const preview = await imageStorage.preview({ id: imageId, ownerUid: ownerUid || currentUser.uid, feature: 'feedback' });
      openImagePreview(preview.url);
    } catch (err) {
      setError(err.message || 'Failed to load screenshot preview.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!description.trim()) {
      setError('Please provide a description');
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      const editingFeedback = editingFeedbackId ? myFeedbacks.find((f) => f.id === editingFeedbackId) : null;
      const existingImageIds = Array.isArray(editingFeedback?.imageIds) ? editingFeedback.imageIds : [];
      const targetId = editingFeedbackId || doc(collection(db, 'feedbacks')).id;
      let imageIds = [];

      if (imageFiles.length > 0) {
        if (existingImageIds.length + imageFiles.length > 3) {
          setError('You can only attach up to 3 images per feedback.');
          setIsSubmitting(false);
          return;
        }

        if (!isImagesConfigured()) {
          setError('Image uploads require Cloudflare R2 storage to be configured. Please remove images or submit text feedback.');
          setIsSubmitting(false);
          return;
        }

        for (const file of imageFiles) {
          const record = await imageStorage.save(file, {
            feature: 'feedback',
            parentId: targetId,
            ownerUid: currentUser.uid
          });
          imageIds.push(record.id);
        }
      }

      if (editingFeedbackId) {
        const mergedImageIds = Array.from(new Set([...existingImageIds, ...imageIds]));
        const updateData = {
          description: description,
          status: 'new', // Reset status back to pending after edit
          updatedAt: serverTimestamp()
        };
        if (imageIds.length > 0) {
          updateData.imageIds = mergedImageIds;
        }
        await updateDoc(doc(db, 'feedbacks', editingFeedbackId), updateData);
      } else {
        const newRef = doc(db, 'feedbacks', targetId);
        await setDoc(newRef, {
          userId: currentUser.uid,
          username: currentUser.username || currentUser.email?.split('@')[0] || 'User',
          email: currentUser.email,
          description: description,
          imageIds: imageIds,
          imageUrls: [],
          status: 'new', // new, replied, read
          createdAt: serverTimestamp()
        });
      }

      setIsSuccess(true);
      setTimeout(() => {
        setIsSuccess(false);
        setDescription('');
        setEditingFeedbackId(null);
        setImageFiles([]);
        setViewMode('list');
      }, 1500);

    } catch (err) {
      console.error('Error submitting feedback:', err);
      setError('Failed to submit feedback. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <button
        onClick={handleOpen}
        className={`button-secondary header-btn zc-utility-btn ${iconOnly ? 'zc-utility-icon-only' : ''}`}
        style={{ position: 'relative', overflow: 'visible' }}
        title="Send Feedback / Report Bug"
        aria-label="Send Feedback or Report Bug"
      >
        <MessageSquare size={15} />
        {!iconOnly && <span className="header-btn-label">Feedback</span>}
        
        {/* Unread Notification Badge */}
        {unreadCount > 0 && (
          <span className="zc-utility-badge">
            {unreadCount}
          </span>
        )}
      </button>

      {isOpen && createPortal(
        <div 
          style={{
            position: 'fixed',
            top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            zIndex: 100,
            padding: '2rem 1rem',
            overflowY: 'auto'
          }}
          className="smooth-scroll"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsOpen(false);
          }}
          onPaste={(e) => {
            if (viewMode === 'form' && e.clipboardData.files && e.clipboardData.files.length > 0) {
              const files = Array.from(e.clipboardData.files).filter(f => f.type.startsWith('image/'));
              const validFiles = files.filter(f => {
                if (f.size > 5 * 1024 * 1024) {
                  setError('Each image must be less than 5MB');
                  return false;
                }
                return true;
              });
              if (validFiles.length > 0) {
                setImageFiles(prev => [...prev, ...validFiles]);
                setError('');
              }
            }
          }}
        >
          <div 
            className="glass-panel" 
            role="dialog"
            aria-modal="true"
            aria-labelledby="feedback-widget-title"
            style={{
              width: '100%',
              maxWidth: '550px',
              margin: 'auto',
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              borderRadius: 'var(--radius-lg)',
              display: 'flex',
              flexDirection: 'column',
              maxHeight: '85vh',
              overflow: 'hidden'
            }}
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div style={{
              padding: '1.25rem 1.5rem',
              borderBottom: '1px solid var(--border-color)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              backgroundColor: 'var(--bg-surface-elevated)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                {viewMode === 'form' && myFeedbacks.length > 0 && (
                  <button
                    onClick={() => { setViewMode('list'); setDescription(''); setEditingFeedbackId(null); }}
                    aria-label="Back to feedbacks list"
                    style={{ background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}
                  >
                    <ArrowLeft size={20} />
                  </button>
                )}
                <h2 id="feedback-widget-title" style={{ margin: 0, fontSize: '1.25rem', fontWeight: 600 }}>
                  {viewMode === 'list' ? 'My Feedbacks' : 'Send Feedback'}
                </h2>
              </div>
              <button 
                onClick={() => setIsOpen(false)}
                aria-label="Close feedback dialog"
                style={{
                  background: 'none', border: 'none',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer'
                }}
              >
                <X size={24} />
              </button>
            </div>

            {/* Content Area */}
            <div className="smooth-scroll" style={{ padding: '1.5rem', overflowY: 'auto', flex: 1 }}>
              
              {/* LIST VIEW */}
              {viewMode === 'list' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                  <button
                    className="button-primary"
                    onClick={() => { setEditingFeedbackId(null); setDescription(''); setViewMode('form'); }}
                    style={{ width: '100%', justifyContent: 'center', padding: '0.75rem' }}
                  >
                    <Plus size={18} style={{ marginRight: '0.5rem' }} />
                    Create New Feedback
                  </button>

                  {myFeedbacks.length === 0 ? (
                    <div style={{ textAlign: 'center', color: 'var(--text-tertiary)', padding: '2rem 0' }}>
                      No feedbacks yet.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                      {myFeedbacks.map(fb => (
                        <div key={fb.id} style={{
                          backgroundColor: 'var(--bg-base)',
                          border: '1px solid var(--border-color)',
                          borderRadius: 'var(--radius-md)',
                          padding: '1rem',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.75rem'
                        }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                            <span>{fb.createdAt ? new Date(fb.createdAt.toMillis ? fb.createdAt.toMillis() : fb.createdAt).toLocaleString() : 'Just now'}</span>
                            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                              {fb.status === 'new' && <span style={{ backgroundColor: 'color-mix(in srgb, #eab308 15%, transparent)', color: '#eab308', padding: '0.1rem 0.5rem', borderRadius: '1rem', fontWeight: 600 }}>Pending</span>}
                              {fb.status === 'user_replied' && <span style={{ backgroundColor: 'color-mix(in srgb, #3b82f6 15%, transparent)', color: '#3b82f6', padding: '0.1rem 0.5rem', borderRadius: '1rem', fontWeight: 600 }}>You Replied</span>}
                              {fb.status === 'replied' && <span style={{ backgroundColor: 'color-mix(in srgb, var(--accent-primary) 15%, transparent)', color: 'var(--accent-primary)', padding: '0.1rem 0.5rem', borderRadius: '1rem', fontWeight: 600 }}>New Reply</span>}
                              {fb.status === 'read' && <span style={{ backgroundColor: 'color-mix(in srgb, var(--text-tertiary) 15%, transparent)', color: 'var(--text-tertiary)', padding: '0.1rem 0.5rem', borderRadius: '1rem', fontWeight: 600 }}>Replied</span>}
                              {(fb.status === 'resolved' || fb.status === 'resolved_read') && <span style={{ backgroundColor: 'color-mix(in srgb, #10b981 15%, transparent)', color: '#10b981', padding: '0.1rem 0.5rem', borderRadius: '1rem', fontWeight: 600 }}>Resolved</span>}
                            </div>
                          </div>
                          
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                            <div style={{ color: 'var(--text-primary)', fontSize: '0.9rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', flex: 1 }}>
                              {fb.description}
                            </div>
                            
                            {fb.status === 'new' && (
                              <button
                                onClick={() => {
                                  setEditingFeedbackId(fb.id);
                                  setDescription(fb.description);
                                  setImageFiles([]);
                                  setViewMode('form');
                                }}
                                className="button-secondary"
                                style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.25rem', marginLeft: '0.5rem' }}
                              >
                                <Pencil size={12} /> Edit
                              </button>
                            )}
                          </div>

                          {(fb.imageUrls?.length > 0 || fb.imageUrl || fb.imageIds?.length > 0) && (() => {
                            const hasVerifiedR2Migration = fb.imageMigration?.status === 'verified' && fb.imageIds?.length > 0 && isImagesConfigured();
                            const legacyImages = hasVerifiedR2Migration ? [] : (fb.imageUrls || (fb.imageUrl ? [fb.imageUrl] : []));
                            return (
                              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                                {legacyImages.map((url, i) => (
                                  <button key={`legacy-${i}`} onClick={() => openImagePreview(url)} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.75rem', color: 'var(--accent-primary)', border: '1px solid var(--accent-primary)', cursor: 'pointer', padding: '0.3rem 0.6rem', backgroundColor: 'transparent', borderRadius: 'var(--radius-sm)', transition: 'all 0.2s' }} onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'rgba(59, 130, 246, 0.1)'} onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}>
                                    <ImageIcon size={14} /> Image {i + 1}
                                  </button>
                                ))}
                                {fb.imageIds?.map((id, i) => (
                                  <button key={`r2-${i}`} onClick={() => handleViewImage(id, fb.userId)} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.75rem', color: 'var(--accent-primary)', border: '1px solid var(--accent-primary)', cursor: 'pointer', padding: '0.3rem 0.6rem', backgroundColor: 'transparent', borderRadius: 'var(--radius-sm)', transition: 'all 0.2s' }} onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'rgba(59, 130, 246, 0.1)'} onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}>
                                    <ImageIcon size={14} /> Screenshot {i + 1}
                                  </button>
                                ))}
                              </div>
                            );
                          })()}

                          {/* Conversation Thread */}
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
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.5rem' }}>
                                    {thread.map((msg, idx) => {
                                      const isAdmin = msg.sender === 'admin';
                                      const msgTime = msg.createdAt?.toDate 
                                        ? msg.createdAt.toDate().toLocaleString() 
                                        : (msg.createdAt ? new Date(msg.createdAt).toLocaleString() : '');

                                      return (
                                        <div 
                                          key={idx}
                                          style={{
                                            padding: '0.65rem 0.85rem',
                                            borderRadius: 'var(--radius-sm)',
                                            fontSize: '0.85rem',
                                            backgroundColor: isAdmin 
                                              ? ((fb.status === 'resolved' || fb.status === 'resolved_read') ? 'rgba(16, 185, 129, 0.08)' : 'rgba(99, 102, 241, 0.08)')
                                              : 'var(--bg-surface-elevated)',
                                            borderLeft: `3px solid ${isAdmin 
                                              ? ((fb.status === 'resolved' || fb.status === 'resolved_read') ? '#10b981' : 'var(--accent-primary)') 
                                              : 'var(--border-color)'}`,
                                            borderTop: '1px solid var(--border-color)',
                                            borderRight: '1px solid var(--border-color)',
                                            borderBottom: '1px solid var(--border-color)',
                                          }}
                                        >
                                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
                                            <span style={{ 
                                              fontWeight: 600, 
                                              color: isAdmin 
                                                ? ((fb.status === 'resolved' || fb.status === 'resolved_read') ? '#10b981' : 'var(--accent-primary)') 
                                                : 'var(--text-primary)',
                                              display: 'flex',
                                              alignItems: 'center',
                                              gap: '0.35rem'
                                            }}>
                                              {isAdmin ? (
                                                <>
                                                  <Shield size={12} />
                                                  <span>{msg.senderName || 'Admin'}</span>
                                                </>
                                              ) : (
                                                <span>{msg.senderName || 'You'}</span>
                                              )}
                                            </span>
                                            {msgTime && (
                                              <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>
                                                {msgTime}
                                              </span>
                                            )}
                                          </div>
                                          <div style={{ color: 'var(--text-primary)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.5 }}>
                                            {msg.text}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}

                                {/* User reply input */}
                                <div style={{ 
                                  marginTop: '0.5rem', 
                                  paddingTop: '0.65rem', 
                                  borderTop: '1px dashed var(--border-color)',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '0.4rem'
                                }}>
                                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                                    <textarea
                                      placeholder={fb.status === 'resolved' || fb.status === 'resolved_read' 
                                        ? "Reply to follow up or ask more..." 
                                        : "Reply to Admin..."}
                                      value={userReplyDrafts[fb.id] || ''}
                                      onChange={(e) => setUserReplyDrafts(prev => ({ ...prev, [fb.id]: e.target.value }))}
                                      rows={1}
                                      style={{
                                        flex: 1,
                                        padding: '0.45rem 0.65rem',
                                        borderRadius: 'var(--radius-sm)',
                                        border: '1px solid var(--border-color)',
                                        backgroundColor: 'var(--bg-surface)',
                                        color: 'var(--text-primary)',
                                        fontSize: '0.85rem',
                                        fontFamily: 'inherit',
                                        resize: 'vertical',
                                        minHeight: '36px',
                                        maxHeight: '120px',
                                        outline: 'none'
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                                          e.preventDefault();
                                          handleSendUserReply(fb.id);
                                        }
                                      }}
                                    />
                                    <button
                                      onClick={() => handleSendUserReply(fb.id)}
                                      disabled={!userReplyDrafts[fb.id]?.trim() || submittingReplyId === fb.id}
                                      className="button-primary"
                                      style={{
                                        padding: '0.4rem 0.75rem',
                                        fontSize: '0.8rem',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '0.35rem',
                                        alignSelf: 'flex-end',
                                        opacity: (!userReplyDrafts[fb.id]?.trim() || submittingReplyId === fb.id) ? 0.5 : 1,
                                        cursor: (!userReplyDrafts[fb.id]?.trim() || submittingReplyId === fb.id) ? 'not-allowed' : 'pointer'
                                      }}
                                      title="Send Reply (Ctrl+Enter)"
                                    >
                                      {submittingReplyId === fb.id ? <Loader2 size={13} className="spin" /> : <Send size={13} />}
                                      <span>Reply</span>
                                    </button>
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

              {/* FORM VIEW */}
              {viewMode === 'form' && (
                <>
                  {isSuccess ? (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '2rem 0', color: 'var(--success)' }}>
                      <CheckCircle2 size={48} style={{ marginBottom: '1rem' }} />
                      <p style={{ margin: 0, fontWeight: 500, fontSize: '1.1rem' }}>Feedback sent successfully!</p>
                      <p style={{ margin: '0.5rem 0 0', color: 'var(--text-secondary)' }}>Thank you for your help.</p>
                    </div>
                  ) : (
                    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                      <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 500 }}>
                          {editingFeedbackId ? 'Edit Description' : 'Description'} <span style={{ color: 'var(--error)' }}>*</span>
                        </label>
                        <textarea
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                          placeholder="Describe the issue or your suggestion in detail..."
                          style={{
                            width: '100%',
                            minHeight: '120px',
                            padding: '0.75rem',
                            borderRadius: 'var(--radius-md)',
                            border: '1px solid var(--border-color)',
                            backgroundColor: 'rgba(0,0,0,0.2)',
                            color: 'var(--text-primary)',
                            resize: 'vertical',
                            fontFamily: 'inherit'
                          }}
                          required
                        />
                      </div>

                      <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 500 }}>
                          {editingFeedbackId ? 'Replace Screenshot (Optional - overwrites old images)' : 'Attach Screenshot (Optional)'}
                        </label>
                        <div style={{
                          border: '1px dashed var(--border-color)',
                          borderRadius: 'var(--radius-md)',
                          padding: '1rem',
                          textAlign: 'center',
                          backgroundColor: 'rgba(0,0,0,0.1)',
                          position: 'relative',
                          cursor: 'pointer'
                        }}
                        onClick={() => document.getElementById('feedback-image-upload').click()}
                        >
                          <input 
                            type="file" 
                            id="feedback-image-upload"
                            accept="image/*"
                            multiple
                            onChange={handleImageChange}
                            style={{ display: 'none' }}
                          />
                          
                          {imageFiles.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'center', marginBottom: '1rem' }}>
                              {imageFiles.map((file, idx) => (
                                <div key={idx} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', position: 'relative' }}>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setImageFiles(prev => prev.filter((_, i) => i !== idx));
                                      document.getElementById('feedback-image-upload').value = '';
                                    }}
                                    style={{
                                      position: 'absolute',
                                      top: '-0.5rem', right: '-0.5rem',
                                      backgroundColor: 'var(--error)',
                                      color: 'white',
                                      border: 'none',
                                      borderRadius: '50%',
                                      width: '24px', height: '24px',
                                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                                      cursor: 'pointer',
                                      boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                                    }}
                                    title="Remove Image"
                                  >
                                    <X size={14} />
                                  </button>
                                  <img 
                                    src={filePreviews[idx] || ''} 
                                    alt={`Preview ${idx}`} 
                                    style={{ maxWidth: '100px', maxHeight: '100px', borderRadius: 'var(--radius-sm)', objectFit: 'cover' }} 
                                  />
                                </div>
                              ))}
                            </div>
                          )}
                          
                          <div style={{ color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                            <Upload size={24} />
                            <span>Click to upload or Paste (Ctrl+V) image(s)</span>
                          </div>
                        </div>
                      </div>

                      {error && (
                        <div style={{ color: 'var(--error)', fontSize: '0.875rem' }}>
                          {error}
                        </div>
                      )}

                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem', marginTop: '1rem' }}>
                        <button 
                          type="button"
                          onClick={() => {
                            if (myFeedbacks.length > 0) setViewMode('list');
                            else setIsOpen(false);
                          }}
                          className="button-secondary"
                          disabled={isSubmitting}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={isSubmitting || !description.trim()}
                          className="button-primary"
                          style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem', padding: '0.75rem', marginTop: '0.5rem' }}
                        >
                          {isSubmitting ? <Loader2 size={18} className="spin" /> : (editingFeedbackId ? <Pencil size={18} /> : <Upload size={18} />)}
                          {isSubmitting ? (editingFeedbackId ? 'Updating...' : 'Sending...') : (editingFeedbackId ? 'Update Feedback' : 'Send Feedback')}
                        </button>
                      </div>
                    </form>
                  )}
                  {!isSuccess && <ContactZero />}
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Image View Modal */}
      {selectedImage && createPortal(
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.8)', zIndex: 10000,
          display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '2rem'
        }} onClick={closeSelectedImage}>
          <img src={selectedImage} alt="Feedback Screenshot" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 'var(--radius-md)' }} onClick={e => e.stopPropagation()} />
          <button onClick={closeSelectedImage} style={{
            position: 'absolute', top: '1rem', right: '1rem', background: 'var(--bg-surface)', border: 'none',
            borderRadius: '50%', width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', boxShadow: '0 4px 12px rgba(0,0,0,0.2)'
          }}>
            <X size={24} color="var(--text-primary)" />
          </button>
        </div>,
        document.body
      )}
    </>
  );
}
