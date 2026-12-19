import "./AdminResponsive.css";
import { Link } from "react-router-dom";
// src/pages/admin/HomeEditor.jsx - D1 Database Version
import { lazy, Suspense, useState, useEffect, useRef } from 'react';
import { 
  getAllQuickAccessAdminFromD1,
  addQuickAccessButtonToD1,
  updateQuickAccessButtonInD1,
  deleteQuickAccessButtonFromD1,
  reorderQuickAccessButtonsInD1,
  getAllCategoriesAdminFromD1,
  addCategoryToD1,
  updateCategoryInD1,
  deleteCategoryFromD1,
  getAllNotificationsAdminFromD1,
  createNotificationInD1,
  updateNotificationInD1,
  deleteNotificationFromD1,
  getAllSliderCardsAdminFromD1,
  addSliderCardToD1,
  updateSliderCardInD1,
  deleteSliderCardFromD1,
  reorderSliderCardsInD1
} from '../../services/d1Service';
import * as Icons from 'lucide-react';
import IconPicker, { AVAILABLE_ICONS, CATEGORY_ICONS, getIconComponent } from '../../components/IconPicker';
import { BANNER_TEMPLATES, bannerTemplateValue, getBannerTemplate } from '../../utils/bannerTemplates';

const HomeSliderWorkspace = lazy(() => import('../../homesliderx/Workspace'));

// Cloudinary configuration
const CLOUDINARY_CLOUD_NAME = 'djnwoi3hk';
const CLOUDINARY_UPLOAD_PRESET = 'onlibry_blog';


function HomeEditor() {
  const [activeTab, setActiveTab] = useState('buttons');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [reordering, setReordering] = useState(false);
  const fileInputRef = useRef(null);
  const [currentUploadTarget, setCurrentUploadTarget] = useState(null);
  
  // Quick Access Buttons State
  const [buttons, setButtons] = useState([]);
  const [editingButton, setEditingButton] = useState(null);
  const isCompact = activeTab === 'smallLinks';
  const visibleButtons = buttons.filter(b => (b.icon === '__compact_link__') === isCompact);
  
  // Categories State
  const [categories, setCategories] = useState([]);
  const [editingCategory, setEditingCategory] = useState(null);
  
  // Notifications State
  const [notifications, setNotifications] = useState([]);
  const [editingNotification, setEditingNotification] = useState(null);
  const [showNotifModal, setShowNotifModal] = useState(false);
  
  // Slider Cards State
  const [sliderCards, setSliderCards] = useState([]);
  const [editingCard, setEditingCard] = useState(null);
  const [showCardModal, setShowCardModal] = useState(false);
  
  // Form States
  const [buttonForm, setButtonForm] = useState({ label: '', icon: 'Folder', path: '', order: 0 });
  const [categoryForm, setCategoryForm] = useState({ name: '', slug: '', color: 'gray', icon: 'Bell', order: 0 });
  const [notificationForm, setNotificationForm] = useState({ 
    title: '', content: '', category_id: '', link: '', image_url: '', is_pinned: 0, status: 'published' 
  });
  const [cardForm, setCardForm] = useState({ 
  title: '', description: '', image_url: '', link: '', 
  button_text: '',  // ✅ Empty by default
  order: 0 
});

  // Upload image to Cloudinary
  const uploadImage = async (file) => {
    setUploading(true);
    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
    formData.append('folder', 'onlibry-notifications');
    
    try {
      const response = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, {
        method: 'POST',
        body: formData
      });
      const data = await response.json();
      if (data.secure_url) {
        return data.secure_url;
      }
      throw new Error('Upload failed');
    } catch (error) {
      console.error('Upload error:', error);
      alert('Image upload failed. Please try again.');
      return null;
    } finally {
      setUploading(false);
    }
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    const imageUrl = await uploadImage(file);
    if (imageUrl) {
      if (currentUploadTarget === 'notification') {
        setNotificationForm({ ...notificationForm, image_url: imageUrl });
      } else if (currentUploadTarget === 'slider') {
        setCardForm({ ...cardForm, image_url: imageUrl });
      }
    }
    fileInputRef.current.value = '';
  };

  const openImageUpload = (target) => {
    setCurrentUploadTarget(target);
    fileInputRef.current.click();
  };

  const loadButtons = async () => {
    const data = await getAllQuickAccessAdminFromD1();
    setButtons(data);
  };

  const loadCategories = async () => {
    const data = await getAllCategoriesAdminFromD1();
    setCategories(data);
  };

  const loadNotifications = async () => {
    const data = await getAllNotificationsAdminFromD1();
    setNotifications(data);
  };

  const loadSliderCards = async () => {
    const data = await getAllSliderCardsAdminFromD1();
    setSliderCards(data);
  };

  const loadAllData = async () => {
    setLoading(true);
    await Promise.all([
      loadButtons(),
      loadCategories(),
      loadNotifications(),
      loadSliderCards()
    ]);
    setLoading(false);
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadAllData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ============================================
  // QUICK ACCESS BUTTONS CRUD
  // ============================================
  
  const handleSaveButton = async () => {
    const path = buttonForm.path.trim();
    const label = buttonForm.label.trim();
    if (!label || !(/^(\/(?![/\\])|https?:\/\/)/i.test(path)) || /[\\\s]/.test(path)) {
      alert('Enter a label and a valid internal path or HTTP(S) URL.');
      return;
    }
    const payload = { ...buttonForm, label, path, icon: isCompact ? '__compact_link__' : buttonForm.icon };
    const result = editingButton
      ? await updateQuickAccessButtonInD1(editingButton.id, payload)
      : await addQuickAccessButtonToD1(payload);
    if (!result?.success) { alert('Unable to save button.'); return; }
    setEditingButton(null);
    setButtonForm({ label: '', icon: 'Folder', path: '', order: 0 });
    await loadButtons();
  };

  const handleDeleteButton = async (id) => {
    if (window.confirm('Delete this button?')) {
      await deleteQuickAccessButtonFromD1(id);
      await loadButtons();
    }
  };

  const handleEditButton = (button) => {
    setEditingButton(button);
    setButtonForm({
      label: button.label,
      icon: button.icon,
      path: button.path,
      order: button.order
    });
  };

  const moveButton = async (index, delta) => {
    const other = index + delta;
    if (other < 0 || other >= visibleButtons.length || reordering) return;
    const reordered = [...visibleButtons];
    [reordered[index], reordered[other]] = [reordered[other], reordered[index]];
    const updated = reordered.map((btn, idx) => ({ ...btn, order: idx + 1 }));
    setReordering(true);
    try {
      await reorderQuickAccessButtonsInD1(updated);
      await loadButtons();
    } catch { alert('Unable to save order.'); }
    finally { setReordering(false); }
  };
  const moveButtonUp = index => moveButton(index, -1);
  const moveButtonDown = index => moveButton(index, 1);
  const openButtonTab = tab => {
    setEditingButton(null);
    setButtonForm({ label: '', icon: 'Folder', path: '', order: 0 });
    setActiveTab(tab);
  };


  // ============================================
  // CATEGORIES CRUD
  // ============================================
  
  const handleSaveCategory = async () => {
    if (editingCategory) {
      await updateCategoryInD1(editingCategory.id, categoryForm);
    } else {
      await addCategoryToD1(categoryForm);
    }
    setEditingCategory(null);
    setCategoryForm({ name: '', slug: '', color: 'gray', icon: 'Bell', order: 0 });
    await loadCategories();
  };

  const handleDeleteCategory = async (id) => {
    if (window.confirm('Delete this category? All notifications in this category will be affected.')) {
      await deleteCategoryFromD1(id);
      await loadCategories();
    }
  };

  const handleEditCategory = (category) => {
    setEditingCategory(category);
    setCategoryForm({
      name: category.name,
      slug: category.slug,
      color: category.color,
      icon: category.icon,
      order: category.order
    });
  };

  // ============================================
  // NOTIFICATIONS CRUD
  // ============================================
  
  const handleSaveNotification = async () => {
    if (editingNotification) {
      await updateNotificationInD1(editingNotification.id, notificationForm);
    } else {
      await createNotificationInD1(notificationForm);
    }
    setEditingNotification(null);
    setShowNotifModal(false);
    setNotificationForm({ title: '', content: '', category_id: '', link: '', image_url: '', is_pinned: 0, status: 'published' });
    await loadNotifications();
  };

  const handleDeleteNotification = async (id) => {
    if (window.confirm('Delete this notification?')) {
      await deleteNotificationFromD1(id);
      await loadNotifications();
    }
  };

  const handleEditNotification = (notification) => {
    setEditingNotification(notification);
    setNotificationForm({
      title: notification.title,
      content: notification.content,
      category_id: notification.category_id,
      link: notification.link || '',
      image_url: notification.image_url || '',
      is_pinned: notification.is_pinned || 0,
      status: notification.status || 'published'
    });
    setShowNotifModal(true);
  };

  // ============================================
  // SLIDER CARDS CRUD
  // ============================================
  
  const handleSaveCard = async () => {
    if (editingCard) {
      await updateSliderCardInD1(editingCard.id, cardForm);
    } else {
      await addSliderCardToD1(cardForm);
    }
    setEditingCard(null);
    setShowCardModal(false);
    setCardForm({ title: '', description: '', image_url: '', link: '', button_text: 'View More', order: 0 });
    await loadSliderCards();
  };

  const handleDeleteCard = async (id) => {
    if (window.confirm('Delete this slider card?')) {
      await deleteSliderCardFromD1(id);
      await loadSliderCards();
    }
  };

  const handleEditCard = (card) => {
    setEditingCard(card);
    setCardForm({
      title: card.title,
      description: card.description || '',
      image_url: card.image_url,
      link: card.link || '',
      button_text: card.button_text || 'View More',
      order: card.order
    });
    setShowCardModal(true);
  };

  const handleReorderCards = async (draggedId, targetId) => {
    const draggedIndex = sliderCards.findIndex(c => c.id === draggedId);
    const targetIndex = sliderCards.findIndex(c => c.id === targetId);
    if (draggedIndex === targetIndex) return;
    
    const newCards = [...sliderCards];
    const [removed] = newCards.splice(draggedIndex, 1);
    newCards.splice(targetIndex, 0, removed);
    
    const updatedCards = newCards.map((card, idx) => ({ ...card, order: idx + 1 }));
    setSliderCards(updatedCards);
    await reorderSliderCardsInD1(updatedCards);
  };

  // Color options for categories
  const colorOptions = [
    { value: 'red', label: '🔴 Red' },
    { value: 'blue', label: '🔵 Blue' },
    { value: 'green', label: '🟢 Green' },
    { value: 'yellow', label: '🟡 Yellow' },
    { value: 'purple', label: '🟣 Purple' },
    { value: 'pink', label: '🌸 Pink' },
    { value: 'orange', label: '🟠 Orange' },
    { value: 'gray', label: '⚪ Gray' }
  ];

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="w-8 h-8 border-4 border-green-500 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  return (
    <div className="admin-responsive admin-home">
      {/* Hidden file input for image upload */}
      <input type="file" ref={fileInputRef} accept="image/*" style={{ display: 'none' }} onChange={handleImageUpload} />

      {/* Tabs - Horizontal Scrollable for Mobile */}
      <Link className="mb-4 inline-block text-sm text-green-800 underline" to="/admin/algorithmx">AlgorithmX homepage layout settings</Link>
      <div className="admin-tabs flex flex-wrap gap-2 mb-6 border-b border-gray-200 pb-3">
        <button onClick={() => openButtonTab('buttons')} className={`px-4 py-2 rounded-lg text-sm font-medium transition whitespace-nowrap ${activeTab === 'buttons' ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
          🔘 Quick Access Buttons
        </button>
        <button onClick={() => openButtonTab('smallLinks')} className={`px-4 py-2 rounded-lg text-sm font-medium transition whitespace-nowrap ${isCompact ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
          🔗 Small Links
        </button>
        <button onClick={() => setActiveTab('categories')} className={`px-4 py-2 rounded-lg text-sm font-medium transition whitespace-nowrap ${activeTab === 'categories' ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
          🏷️ Categories
        </button>
        <button onClick={() => setActiveTab('notifications')} className={`px-4 py-2 rounded-lg text-sm font-medium transition whitespace-nowrap ${activeTab === 'notifications' ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
          📢 Notifications
        </button>
        <button onClick={() => setActiveTab('slider')} className={`px-4 py-2 rounded-lg text-sm font-medium transition whitespace-nowrap ${activeTab === 'slider' ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
          🎠 Legacy Slider Cards
        </button>
        <button onClick={() => setActiveTab('studio')} className={`px-4 py-2 rounded-lg text-sm font-medium transition whitespace-nowrap ${activeTab === 'studio' ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
          HomeSliderX V2.0
        </button>
      </div>
      {activeTab === 'studio' && <Suspense fallback={<p>Loading HomeSliderX…</p>}>
        <HomeSliderWorkspace legacy={sliderCards} />
      </Suspense>}

      {/* ============================================ */}
      {/* QUICK ACCESS BUTTONS TAB */}
      {/* ============================================ */}
      {(activeTab === 'buttons' || isCompact) && (
        <div>
          {reordering && (
            <div className="mb-4 p-2 bg-blue-100 text-blue-700 rounded-lg text-sm text-center">
              ⏳ Saving order...
            </div>
          )}

          <div className="bg-gray-50 rounded-lg p-4 mb-6 border border-gray-200">
            <h3 className="font-semibold text-gray-800 mb-3">
              {isCompact ? (editingButton ? 'Edit Small Link' : 'Add Small Link') : (editingButton ? '✏️ Edit Button' : '➕ Add New Button')}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                placeholder="Label (e.g., Files)"
                value={buttonForm.label}
                onChange={(e) => setButtonForm({ ...buttonForm, label: e.target.value })}
                className="px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500"
              />
              
              {!isCompact && <IconPicker
                value={buttonForm.icon}
                onChange={(iconName) => setButtonForm({ ...buttonForm, icon: iconName })}
                placeholder="Select Icon"
                iconSize={20}
                iconColor="text-green-600"
                pickerWidth="w-full"
                pickerColumns={6}
                iconsList={AVAILABLE_ICONS}
              />}
              
              <input
                type="text"
                placeholder="Path (e.g., /files)"
                value={buttonForm.path}
                onChange={(e) => setButtonForm({ ...buttonForm, path: e.target.value })}
                className="px-3 py-2 border border-gray-300 rounded-lg"
              />
            </div>
            <div className="flex gap-2 mt-3">
              <button onClick={handleSaveButton} className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm hover:bg-green-700">
                {editingButton ? 'Update' : 'Add'}
              </button>
              {editingButton && (
                <button onClick={() => { setEditingButton(null); setButtonForm({ label: '', icon: 'Folder', path: '', order: 0 }); }} className="px-4 py-2 bg-gray-500 text-white rounded-lg text-sm hover:bg-gray-600">
                  Cancel
                </button>
              )}
            </div>
          </div>

          <div className="admin-table-wrap">
            <table className="w-full text-sm border border-gray-200 rounded-lg">
              <thead className="bg-gray-50">
                <tr>
                  <th className="p-3 text-left">Order</th>
                  {!isCompact && <th className="p-3 text-left">Icon</th>}
                  <th className="p-3 text-left">Label</th>
                  <th className="p-3 text-left">Path</th>
                  <th className="p-3 text-left">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleButtons.map((btn, idx) => {
                  const IconComponent = getIconComponent(btn.icon);
                  return (
                    <tr key={btn.id} className="border-b border-gray-200 hover:bg-gray-50">
                      <td data-label="Order" className="p-3">
                        <div className="flex items-center gap-1">
                          <span className="text-gray-500 w-8">{btn.order}</span>
                          <div className="flex flex-col">
                            <button
                              onClick={() => moveButtonUp(idx)}
                              disabled={idx === 0 || reordering}
                              className="p-1 text-gray-400 hover:text-gray-600 disabled:opacity-30"
                              title="Move Up"
                            >
                              ▲
                            </button>
                            <button
                              onClick={() => moveButtonDown(idx)}
                              disabled={idx === visibleButtons.length - 1 || reordering}
                              className="p-1 text-gray-400 hover:text-gray-600 disabled:opacity-30"
                              title="Move Down"
                            >
                              ▼
                            </button>
                          </div>
                        </div>
                      </td>
                      {!isCompact && <td data-label="Icon" className="p-3">
                        {btn.icon === '__compact_link__' ? <span className="text-xs text-green-700">Small link</span> : IconComponent ? <IconComponent size={20} className="text-green-600" /> : <Icons.Folder size={20} className="text-green-600" />}
                      </td>}
                      <td data-label="Label" className="p-3 font-medium">{btn.label}</td>
                      <td data-label="Path" className="p-3 text-gray-500">{btn.path}</td>
                      <td data-label="Actions" className="p-3">
                        <button onClick={() => handleEditButton(btn)} className="text-blue-600 mr-3 hover:text-blue-800">✏️</button>
                        <button onClick={() => handleDeleteButton(btn.id)} className="text-red-600 hover:text-red-800">🗑️</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          
          {visibleButtons.length === 0 && (
            <div className="text-center py-8 text-gray-500">
              {isCompact ? "No small links added yet." : "No buttons added yet."}
            </div>
          )}
        </div>
      )}

      {/* ============================================ */}
      {/* CATEGORIES TAB */}
      {/* ============================================ */}
      {activeTab === 'categories' && (
        <div>
          <div className="bg-gray-50 rounded-lg p-4 mb-6 border border-gray-200">
            <h3 className="font-semibold text-gray-800 mb-3">
              {editingCategory ? '✏️ Edit Category' : '➕ Add New Category'}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                type="text"
                placeholder="Name (e.g., Exam Notification)"
                value={categoryForm.name}
                onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })}
                className="px-3 py-2 border border-gray-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Slug (e.g., exam)"
                value={categoryForm.slug}
                onChange={(e) => setCategoryForm({ ...categoryForm, slug: e.target.value })}
                className="px-3 py-2 border border-gray-300 rounded-lg"
              />
              <select
                value={categoryForm.color}
                onChange={(e) => setCategoryForm({ ...categoryForm, color: e.target.value })}
                className="px-3 py-2 border border-gray-300 rounded-lg"
              >
                {colorOptions.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
              
              <IconPicker
                value={categoryForm.icon}
                onChange={(iconName) => setCategoryForm({ ...categoryForm, icon: iconName })}
                placeholder="Select Category Icon"
                iconSize={18}
                iconColor={`text-${categoryForm.color}-600`}
                pickerWidth="w-full"
                pickerColumns={4}
                iconsList={CATEGORY_ICONS}
              />
            </div>
            <div className="flex gap-2 mt-3">
              <button onClick={handleSaveCategory} className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm hover:bg-green-700">
                {editingCategory ? 'Update' : 'Add'}
              </button>
              {editingCategory && (
                <button onClick={() => { setEditingCategory(null); setCategoryForm({ name: '', slug: '', color: 'gray', icon: 'Bell', order: 0 }); }} className="px-4 py-2 bg-gray-500 text-white rounded-lg text-sm hover:bg-gray-600">
                  Cancel
                </button>
              )}
            </div>
          </div>

          <div className="admin-table-wrap">
            <table className="w-full text-sm border border-gray-200 rounded-lg">
              <thead className="bg-gray-50">
                <tr>
                  <th className="p-3 text-left">Icon</th>
                  <th className="p-3 text-left">Name</th>
                  <th className="p-3 text-left">Slug</th>
                  <th className="p-3 text-left">Color</th>
                  <th className="p-3 text-left">Actions</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((cat) => {
                  const IconComponent = getIconComponent(cat.icon);
                  return (
                    <tr key={cat.id} className="border-b border-gray-200 hover:bg-gray-50">
                      <td data-label="Icon" className="p-3">
                        {IconComponent ? <IconComponent size={18} className={`text-${cat.color}-600`} /> : <Icons.Bell size={18} className={`text-${cat.color}-600`} />}
                      </td>
                      <td data-label="Name" className="p-3 font-medium">{cat.name}</td>
                      <td data-label="Slug" className="p-3 text-gray-500">{cat.slug}</td>
                      <td data-label="Color" className="p-3">
                        <span className={`px-2 py-1 rounded-full text-xs bg-${cat.color}-100 text-${cat.color}-700`}>
                          {cat.color}
                        </span>
                      </td>
                      <td data-label="Actions" className="p-3">
                        <button onClick={() => handleEditCategory(cat)} className="text-blue-600 mr-3 hover:text-blue-800">✏️</button>
                        <button onClick={() => handleDeleteCategory(cat.id)} className="text-red-600 hover:text-red-800">🗑️</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================ */}
      {/* NOTIFICATIONS TAB */}
      {/* ============================================ */}
      {activeTab === 'notifications' && (
        <div>
          <button onClick={() => { setEditingNotification(null); setNotificationForm({ title: '', content: '', category_id: '', link: '', image_url: '', is_pinned: 0, status: 'published' }); setShowNotifModal(true); }} className="mb-4 px-4 py-2 bg-green-600 text-white rounded-lg text-sm hover:bg-green-700">
            + Create New Notification
          </button>

          <div className="admin-table-wrap">
            <table className="w-full text-sm border border-gray-200 rounded-lg">
              <thead className="bg-gray-50">
                <tr>
                  <th className="p-3 text-left">Title</th>
                  <th className="p-3 text-left">Category</th>
                  <th className="p-3 text-left">Status</th>
                  <th className="p-3 text-left">Pinned</th>
                  <th className="p-3 text-left">Views</th>
                  <th className="p-3 text-left">Actions</th>
                </tr>
              </thead>
              <tbody>
                {notifications.map((notif) => {
                  const category = categories.find(c => c.id === notif.category_id);
                  const IconComponent = category ? getIconComponent(category.icon) : Icons.Bell;
                  return (
                    <tr key={notif.id} className="border-b border-gray-200 hover:bg-gray-50">
                      <td data-label="Title" className="p-3 font-medium break-words">{notif.title}</td>
                      <td data-label="Category" className="p-3">
                        <span className="flex items-center gap-1">
                          {IconComponent ? <IconComponent size={14} /> : <Icons.Bell size={14} />} {category?.name}
                        </span>
                      </td>
                      <td data-label="Status" className="p-3">
                        <span className={`px-2 py-1 rounded-full text-xs ${notif.status === 'published' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                          {notif.status}
                        </span>
                      </td>
                      <td data-label="Pinned" className="p-3">{notif.is_pinned === 1 ? '📌 Yes' : 'No'}</td>
                      <td data-label="Views" className="p-3">{notif.views || 0}</td>
                      <td data-label="Actions" className="p-3">
                        <button onClick={() => handleEditNotification(notif)} className="text-blue-600 mr-3 hover:text-blue-800">✏️</button>
                        <button onClick={() => handleDeleteNotification(notif.id)} className="text-red-600 hover:text-red-800">🗑️</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================ */}
      {/* SLIDER CARDS TAB */}
      {/* ============================================ */}
      {activeTab === 'slider' && (
        <div>
          <button onClick={() => { setEditingCard(null); setCardForm({ title: '', description: '', image_url: '', link: '', button_text: 'View More', order: 0 }); setShowCardModal(true); }} className="mb-4 px-4 py-2 bg-green-600 text-white rounded-lg text-sm hover:bg-green-700">
            + Add New Slider Card
          </button>

          <div className="space-y-3">
            {sliderCards.map((card, idx) => (
              <div key={card.id} className="bg-white rounded-lg p-4 border border-gray-200 admin-slider-row flex flex-wrap items-center gap-4 shadow-sm">
                <div className="flex items-center gap-2">
                  <span className="text-gray-400 text-sm w-8">#{idx + 1}</span>
                  <div className="cursor-move text-gray-400 text-2xl">⋮⋮</div>
                </div>
                {getBannerTemplate(card.image_url) ? (
                  <div className={`w-20 h-16 rounded-lg ${getBannerTemplate(card.image_url).gradient}`} />
                ) : card.image_url ? (
                  <img src={card.image_url} alt={card.title} className="w-20 h-16 object-cover rounded-lg" />
                ) : (
                  <div className="w-20 h-16 bg-gray-100 rounded-lg flex items-center justify-center">
                    <Icons.Image size={24} className="text-gray-400" />
                  </div>
                )}
                <div className="flex-1">
                  <h4 className="font-semibold text-gray-800">{card.title}</h4>
                  <p className="text-sm text-gray-500 truncate">{card.description}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => handleEditCard(card)} className="text-blue-600 hover:text-blue-800">✏️</button>
                  <button onClick={() => handleDeleteCard(card.id)} className="text-red-600 hover:text-red-800">🗑️</button>
                  {idx > 0 && (
                    <button onClick={() => handleReorderCards(card.id, sliderCards[idx-1].id)} className="text-gray-500 hover:text-gray-700">⬆️</button>
                  )}
                  {idx < sliderCards.length - 1 && (
                    <button onClick={() => handleReorderCards(card.id, sliderCards[idx+1].id)} className="text-gray-500 hover:text-gray-700">⬇️</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Notification Modal */}
      {showNotifModal && (
        <div className="admin-modal fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold">{editingNotification ? '✏️ Edit Notification' : '➕ Create Notification'}</h3>
              <button onClick={() => setShowNotifModal(false)} className="text-gray-500 text-2xl hover:text-gray-700">×</button>
            </div>
            
            <div className="space-y-4">
              <input
                type="text"
                placeholder="Title"
                value={notificationForm.title}
                onChange={(e) => setNotificationForm({ ...notificationForm, title: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg"
              />
              
              <select
                value={notificationForm.category_id}
                onChange={(e) => setNotificationForm({ ...notificationForm, category_id: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg"
              >
                <option value="">Select Category</option>
                {categories.map(cat => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
              
              <textarea
                placeholder="Content (in less than 12 words)"
                value={notificationForm.content}
                onChange={(e) => setNotificationForm({ ...notificationForm, content: e.target.value })}
                rows="6"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg"
              />
              
              <input
                type="text"
                placeholder="Link (optional)"
                value={notificationForm.link}
                onChange={(e) => setNotificationForm({ ...notificationForm, link: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg"
              />
              
              <div className="admin-inline-field flex flex-wrap gap-2 items-center">
                <input
                  type="text"
                  placeholder="Image URL"
                  value={notificationForm.image_url}
                  onChange={(e) => setNotificationForm({ ...notificationForm, image_url: e.target.value })}
                  className="flex-1 px-3 py-2 border border-gray-300 rounded-lg"
                />
                <button
                  onClick={() => openImageUpload('notification')}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700"
                  disabled={uploading}
                >
                  {uploading ? '⏳ Uploading...' : '📤 Upload'}
                </button>
              </div>
              
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={notificationForm.is_pinned === 1}
                    onChange={(e) => setNotificationForm({ ...notificationForm, is_pinned: e.target.checked ? 1 : 0 })}
                  />
                  Pin this notification
                </label>
                
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={notificationForm.status === 'published'}
                    onChange={(e) => setNotificationForm({ ...notificationForm, status: e.target.checked ? 'published' : 'draft' })}
                  />
                  Publish now
                </label>
              </div>
              
              <div className="flex gap-3 pt-4">
                <button onClick={handleSaveNotification} className="flex-1 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700">
                  {editingNotification ? 'Update' : 'Create'}
                </button>
                <button onClick={() => setShowNotifModal(false)} className="flex-1 py-2 bg-gray-500 text-white rounded-lg hover:bg-gray-600">
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Slider Card Modal */}
      {showCardModal && (
        <div className="admin-modal fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold">{editingCard ? '✏️ Edit Slider Card' : '➕ Add Slider Card'}</h3>
              <button onClick={() => setShowCardModal(false)} className="text-gray-500 text-2xl hover:text-gray-700">×</button>
            </div>
            
            <div className="space-y-4">
              <input
                type="text"
                placeholder="Title"
                value={cardForm.title}
                onChange={(e) => setCardForm({ ...cardForm, title: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg"
              />
              
              <textarea
                placeholder="Description"
                value={cardForm.description}
                onChange={(e) => setCardForm({ ...cardForm, description: e.target.value })}
                rows="3"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg"
              />

              <div>
                <label className="block text-sm font-medium mb-1">Banner Template (optional)</label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {BANNER_TEMPLATES.map((template) => {
                    const active = cardForm.image_url === bannerTemplateValue(template.key);
                    return (
                      <button
                        type="button"
                        key={template.key}
                        onClick={() => setCardForm({ ...cardForm, image_url: bannerTemplateValue(template.key) })}
                        className={`rounded-lg px-2 py-3 text-xs font-semibold text-white ${template.gradient} ${active ? 'ring-2 ring-green-600 ring-offset-2' : 'hover:opacity-90'}`}
                      >
                        {template.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Pick a ready banner — no image upload needed. Or paste an image URL below.
                  {getBannerTemplate(cardForm.image_url) && (
                    <button type="button" onClick={() => setCardForm({ ...cardForm, image_url: '' })} className="ml-2 font-medium text-red-600">Remove template</button>
                  )}
                </p>
              </div>

              <div className="admin-inline-field flex flex-wrap gap-2 items-center">
                <input
                  type="text"
                  placeholder="Image URL (overrides template)"
                  value={getBannerTemplate(cardForm.image_url) ? '' : cardForm.image_url}
                  onChange={(e) => setCardForm({ ...cardForm, image_url: e.target.value })}
                  className="flex-1 px-3 py-2 border border-gray-300 rounded-lg"
                />
                <button
                  onClick={() => openImageUpload('slider')}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700"
                  disabled={uploading}
                >
                  {uploading ? '⏳' : '📤 Upload'}
                </button>
              </div>
              
              {getBannerTemplate(cardForm.image_url) && (
                <div className={`relative rounded-lg p-4 text-white overflow-hidden ${getBannerTemplate(cardForm.image_url).gradient}`}>
                  <div className="text-base font-bold">{cardForm.title || 'Your banner title'}</div>
                  <div className="text-xs text-white/90 mt-1">{cardForm.description || 'Short description'}</div>
                  {cardForm.button_text && (
                    <span className="inline-block mt-2 rounded bg-white px-2 py-1 text-xs font-medium text-green-700">{cardForm.button_text} →</span>
                  )}
                </div>
              )}
              {cardForm.image_url && !getBannerTemplate(cardForm.image_url) && (
                <img src={cardForm.image_url} alt="Preview" className="w-full h-32 object-cover rounded-lg" />
              )}
              
              <input
                type="text"
                placeholder="Link (e.g., /files or https://...)"
                value={cardForm.link}
                onChange={(e) => setCardForm({ ...cardForm, link: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg"
              />
              
              <input
                type="text"
                placeholder="Button Text (e.g., Explore Now)"
                value={cardForm.button_text}
                onChange={(e) => setCardForm({ ...cardForm, button_text: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg"
              />
              
              <div className="flex gap-3 pt-4">
                <button onClick={handleSaveCard} className="flex-1 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700">
                  {editingCard ? 'Update' : 'Create'}
                </button>
                <button onClick={() => setShowCardModal(false)} className="flex-1 py-2 bg-gray-500 text-white rounded-lg hover:bg-gray-600">
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default HomeEditor;
