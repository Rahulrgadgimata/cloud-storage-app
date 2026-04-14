const SUPABASE_URL = "https://freerfzmkrmnjgstgmsk.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZyZWVyZnpta3Jtbmpnc3RnbXNrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzYwOTYyNzYsImV4cCI6MjA5MTY3MjI3Nn0.pqNYzalC--ugE96tmDto2fzQA5-41mO1b2DdczHj-pc";

// Initialize the Supabase client properly with fallback for different CDN versions
const supabaseClient = (window.supabase && window.supabase.createClient) 
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : (typeof supabase !== 'undefined' && supabase.createClient)
        ? supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
        : null;

if (!supabaseClient) {
    console.error('Failed to initialize Supabase client. Check if the CDN script is loaded.');
}
let currentUser = null;
let currentFiles = [];
let uploadTasks = new Map();
let searchTimeout = null;

// Storage bucket name
const STORAGE_BUCKET = "user-files";

// Utility functions
function formatFileSize(bytes) {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function formatDate(dateString) {
    if (!dateString) return '';
    return new Date(dateString).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function showError(message, duration = 5000) {
    const msg = document.getElementById('auth-msg');
    if (!msg) {
        console.error(message);
        return;
    }
    msg.textContent = message;
    msg.style.color = 'var(--error)';
    setTimeout(() => msg.textContent = '', duration);
}

function showSuccess(message, duration = 5000) {
    const msg = document.getElementById('auth-msg');
    if (!msg) {
        console.log(message);
        return;
    }
    msg.textContent = message;
    msg.style.color = 'var(--success)';
    setTimeout(() => msg.textContent = '', duration);
}

// Notification toast for files page
function showToast(message, type = 'success') {
    // Remove existing toast
    const existing = document.getElementById('toast-notification');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'toast-notification';
    toast.style.cssText = `
        position: fixed;
        bottom: 24px;
        right: 24px;
        padding: 14px 24px;
        border-radius: 12px;
        font-size: 0.9rem;
        font-weight: 500;
        z-index: 200;
        animation: slideUp 0.3s ease forwards;
        display: flex;
        align-items: center;
        gap: 10px;
        box-shadow: 0 8px 32px rgba(0,0,0,0.4);
        max-width: 90vw;
    `;

    if (type === 'success') {
        toast.style.background = 'var(--success)';
        toast.style.color = 'white';
        toast.innerHTML = `<i class="fas fa-check-circle"></i> ${message}`;
    } else {
        toast.style.background = 'var(--error)';
        toast.style.color = 'white';
        toast.innerHTML = `<i class="fas fa-exclamation-circle"></i> ${message}`;
    }

    document.body.appendChild(toast);
    setTimeout(() => {
        toast.style.animation = 'fadeOut 0.3s ease forwards';
        setTimeout(() => toast.remove(), 300);
    }, duration || 3000);
}

// Auth Functions
async function handleAuth(isLogin = true) {
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    
    if (!email || !password) {
        showError('Please enter both email and password');
        return;
    }

    // Show loading state
    const btn = isLogin ? document.getElementById('login-btn') : document.getElementById('signup-btn');
    const originalHTML = btn.innerHTML;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Please wait...';
    btn.disabled = true;

    try {
        if (isLogin) {
            console.log('Login attempt...', { email });
            const { data, error } = await supabaseClient.auth.signInWithPassword({
                email: email,
                password: password
            });
            
            if (error) {
                console.error('Login error details:', error);
                throw error;
            }
            
            console.log('Login success:', data);
            if (data.user) {
                showSuccess('Login successful! Redirecting...');
                setTimeout(() => {
                    window.location.href = 'files.html';
                }, 800);
            }
        } else {
            console.log('Signup attempt...', { email });
            const { data, error } = await supabaseClient.auth.signUp({
                email: email,
                password: password
            });
            
            if (error) {
                console.error('Signup error details:', error);
                throw error;
            }
            
            console.log('Signup success:', data);
            if (data.user?.identities?.length === 0) {
                showError('This email is already registered. Please log in instead.');
            } else if (data.session) {
                showSuccess('Account created and logged in!');
                setTimeout(() => {
                    window.location.href = 'files.html';
                }, 1000);
            } else {
                showSuccess('Account created! You can now sign in.');
            }
        }
    } catch (error) {
        console.error('Auth error:', error);
        showError(error.message);
    } finally {
        btn.innerHTML = originalHTML;
        btn.disabled = false;
    }
}

async function checkAuth() {
    try {
        const { data: { user }, error } = await supabaseClient.auth.getUser();
        
        if (error) throw error;
        
        if (!user) {
            window.location.href = 'index.html';
            return false;
        }
        
        currentUser = user;

        // Update user badge if on files page
        const userEmail = document.getElementById('user-email');
        if (userEmail && user.email) {
            userEmail.textContent = user.email;
        }

        return true;
    } catch (error) {
        console.error('Auth check error:', error);
        window.location.href = 'index.html';
        return false;
    }
}

async function handleLogout() {
    await supabaseClient.auth.signOut();
    window.location.href = 'index.html';
}

// File Management Functions
function getFileIcon(fileName) {
    const ext = fileName.split('.').pop().toLowerCase();
    const icons = {
        pdf: 'file-pdf',
        doc: 'file-word', docx: 'file-word',
        xls: 'file-excel', xlsx: 'file-excel',
        ppt: 'file-powerpoint', pptx: 'file-powerpoint',
        jpg: 'file-image', jpeg: 'file-image', png: 'file-image', gif: 'file-image', webp: 'file-image', svg: 'file-image',
        mp3: 'file-audio', wav: 'file-audio', ogg: 'file-audio',
        mp4: 'file-video', mov: 'file-video', avi: 'file-video', webm: 'file-video',
        zip: 'file-archive', rar: 'file-archive', '7z': 'file-archive', tar: 'file-archive', gz: 'file-archive',
        txt: 'file-alt', md: 'file-alt',
        js: 'file-code', ts: 'file-code', py: 'file-code', html: 'file-code', css: 'file-code', json: 'file-code',
        default: 'file'
    };
    return icons[ext] || icons.default;
}

function createFileCard(file) {
    const fileIcon = getFileIcon(file.name);
    const size = file.metadata ? formatFileSize(file.metadata.size) : '';
    const date = file.created_at ? formatDate(file.created_at) : '';

    return `
        <div class="file-card reveal" data-file-path="${file.name}">
            <div class="file-info">
                <div class="file-icon">
                    <i class="fas fa-${fileIcon}"></i>
                </div>
                <div class="file-meta">
                    <div class="file-name" title="${file.name}">${file.name}</div>
                    <div class="file-size">${size}</div>
                </div>
            </div>
            <div class="file-actions">
                <span class="file-date">${date}</span>
                <div class="file-btns">
                    <button class="preview-btn" title="Preview"><i class="fas fa-eye"></i></button>
                    <button class="download-btn" title="Download"><i class="fas fa-download"></i></button>
                    <button class="delete-btn" title="Delete"><i class="fas fa-trash"></i></button>
                </div>
            </div>
        </div>
    `;
}

async function loadFiles(searchQuery = '', sortBy = 'name-asc') {
    if (!await checkAuth()) return;

    const filesList = document.getElementById('files-list');
    const fileCount = document.getElementById('file-count');

    try {
        const { data, error } = await supabaseClient.storage
            .from(STORAGE_BUCKET)
            .list(currentUser.id);

        if (error) throw error;

        if (!data || data.length === 0) {
            if (fileCount) fileCount.textContent = '0';
            filesList.innerHTML = `
                <div class="empty-state" style="grid-column: 1 / -1;">
                    <i class="fas fa-folder-open"></i>
                    <h3>No files yet</h3>
                    <p>Upload your first file using the area above</p>
                </div>`;
            return;
        }

        // Filter out .emptyFolderPlaceholder files
        let files = data.filter(file => file.name !== '.emptyFolderPlaceholder');

        currentFiles = files.filter(file => 
            file.name.toLowerCase().includes(searchQuery.toLowerCase())
        );

        const [sortField, sortOrder] = sortBy.split('-');
        currentFiles.sort((a, b) => {
            let comparison;
            switch (sortField) {
                case 'name':
                    comparison = a.name.localeCompare(b.name);
                    break;
                case 'date':
                    comparison = new Date(a.created_at) - new Date(b.created_at);
                    break;
                case 'size':
                    comparison = (a.metadata?.size || 0) - (b.metadata?.size || 0);
                    break;
                default:
                    comparison = 0;
            }
            return sortOrder === 'desc' ? -comparison : comparison;
        });

        if (fileCount) fileCount.textContent = currentFiles.length;

        filesList.innerHTML = currentFiles.length 
            ? currentFiles.map(createFileCard).join('')
            : `<div class="empty-state" style="grid-column: 1 / -1;">
                    <i class="fas fa-search"></i>
                    <h3>No results</h3>
                    <p>No files match your search</p>
               </div>`;

        // Add event listeners to new cards
        document.querySelectorAll('.preview-btn').forEach(btn => 
            btn.addEventListener('click', () => handlePreview(btn.closest('.file-card').dataset.filePath))
        );
        document.querySelectorAll('.download-btn').forEach(btn => 
            btn.addEventListener('click', () => handleDownload(btn.closest('.file-card').dataset.filePath))
        );
        document.querySelectorAll('.delete-btn').forEach(btn => 
            btn.addEventListener('click', () => handleDelete(btn.closest('.file-card').dataset.filePath))
        );
    } catch (error) {
        console.error('Error loading files:', error);
        filesList.innerHTML = `
            <div class="empty-state" style="grid-column: 1 / -1;">
                <i class="fas fa-exclamation-triangle" style="color: var(--error);"></i>
                <h3>Error loading files</h3>
                <p>${error.message}</p>
            </div>`;
    }
}

async function handlePreview(filePath) {
    try {
        const modal = document.getElementById('preview-modal');
        const filename = document.getElementById('preview-filename');
        const content = document.getElementById('preview-content');
        const downloadBtn = document.getElementById('preview-download');
        const deleteBtn = document.getElementById('preview-delete');

        filename.textContent = filePath;
        content.innerHTML = '<div style="text-align: center; padding: 40px;"><i class="fas fa-spinner fa-spin fa-2x" style="color: var(--accent);"></i></div>';
        modal.classList.add('active');

        const { data, error } = await supabaseClient.storage
            .from(STORAGE_BUCKET)
            .download(`${currentUser.id}/${filePath}`);

        if (error) throw error;

        const ext = filePath.split('.').pop().toLowerCase();
        if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext)) {
            const url = URL.createObjectURL(data);
            content.innerHTML = `<img src="${url}" style="max-width: 100%; height: auto; border-radius: 8px; display: block;">`;
        } else if (['mp4', 'mov', 'webm'].includes(ext)) {
            const url = URL.createObjectURL(data);
            content.innerHTML = `<video controls style="max-width: 100%; border-radius: 8px;"><source src="${url}"></video>`;
        } else if (['mp3', 'wav', 'ogg'].includes(ext)) {
            const url = URL.createObjectURL(data);
            content.innerHTML = `<audio controls style="width: 100%;"><source src="${url}"></audio>`;
        } else if (ext === 'pdf') {
            const url = URL.createObjectURL(data);
            content.innerHTML = `<iframe src="${url}" style="width: 100%; height: 55vh; border: none; border-radius: 8px;"></iframe>`;
        } else if (['txt', 'md', 'js', 'ts', 'py', 'html', 'css', 'json'].includes(ext)) {
            const text = await data.text();
            content.innerHTML = `<pre style="padding: 16px; background: var(--bg); border-radius: 8px; overflow-x: auto; font-family: 'Fira Code', monospace; font-size: 0.85rem; line-height: 1.6; max-height: 55vh; white-space: pre-wrap; word-break: break-word; color: var(--text-secondary);">${text.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</pre>`;
        } else {
            content.innerHTML = `
                <div style="padding: 40px; text-align: center;">
                    <div style="width: 64px; height: 64px; margin: 0 auto 16px; border-radius: 50%; background: var(--accent-soft); display: flex; align-items: center; justify-content: center;">
                        <i class="fas fa-${getFileIcon(filePath)} fa-2x" style="color: var(--accent);"></i>
                    </div>
                    <p style="color: var(--muted);">Preview not available for this file type</p>
                    <p style="color: var(--muted); font-size: 0.85rem; margin-top: 4px;">Click Download to view the file</p>
                </div>`;
        }

        downloadBtn.onclick = () => handleDownload(filePath);
        deleteBtn.onclick = () => {
            modal.classList.remove('active');
            handleDelete(filePath);
        };
    } catch (error) {
        showToast('Error previewing file: ' + error.message, 'error');
    }
}

async function handleDownload(filePath) {
    try {
        showToast('Downloading ' + filePath + '...', 'success');

        const { data, error } = await supabaseClient.storage
            .from(STORAGE_BUCKET)
            .download(`${currentUser.id}/${filePath}`);

        if (error) throw error;

        const url = URL.createObjectURL(data);
        const a = document.createElement('a');
        a.href = url;
        a.download = filePath;
        a.click();
        URL.revokeObjectURL(url);
    } catch (error) {
        showToast('Error downloading file: ' + error.message, 'error');
    }
}

async function handleDelete(filePath) {
    const modal = document.getElementById('delete-modal');
    const filename = document.getElementById('delete-filename');
    const confirmBtn = document.getElementById('confirm-delete');
    const cancelBtn = document.getElementById('cancel-delete');

    filename.textContent = filePath;
    modal.classList.add('active');

    confirmBtn.onclick = async () => {
        try {
            const originalHTML = confirmBtn.innerHTML;
            confirmBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Deleting...';
            confirmBtn.disabled = true;

            const fullPath = `${currentUser.id}/${filePath}`;
            const { error } = await supabaseClient.storage
                .from(STORAGE_BUCKET)
                .remove([fullPath]);

            if (error) throw error;

            modal.classList.remove('active');
            showToast('File deleted successfully');
            await loadFiles();
        } catch (error) {
            console.error('Delete error:', error);
            showToast('Error deleting file: ' + error.message, 'error');
        } finally {
            confirmBtn.innerHTML = '<i class="fas fa-trash"></i> Delete';
            confirmBtn.disabled = false;
        }
    };

    cancelBtn.onclick = () => modal.classList.remove('active');
}

// Upload Functions
function createProgressElement(file) {
    return `
        <div class="file-progress" data-file="${file.name}">
            <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                <div style="display: flex; align-items: center; gap: 8px; overflow: hidden;">
                    <i class="fas fa-${getFileIcon(file.name)}" style="color: var(--accent); flex-shrink: 0;"></i>
                    <span style="font-weight: 500; font-size: 0.9rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${file.name}</span>
                </div>
                <span class="progress-percentage" style="color: var(--muted); font-size: 0.85rem; flex-shrink: 0; margin-left: 12px;">0%</span>
            </div>
            <div class="progress-bar">
                <div class="progress-fill" style="width: 0%"></div>
            </div>
        </div>
    `;
}

function updateProgress(fileName, progress) {
    const element = document.querySelector(`[data-file="${fileName}"]`);
    if (element) {
        element.querySelector('.progress-percentage').textContent = `${Math.round(progress)}%`;
        element.querySelector('.progress-fill').style.width = `${progress}%`;
    }
}

async function handleUpload(files) {
    if (!await checkAuth()) return;

    const progressSection = document.getElementById('upload-progress-section');
    const progressList = document.getElementById('upload-progress-list');
    
    progressSection.style.display = 'block';
    files = Array.from(files);

    progressList.innerHTML = files.map(createProgressElement).join('');

    const uploads = files.map(async file => {
        try {
            const { error } = await supabaseClient.storage
                .from(STORAGE_BUCKET)
                .upload(`${currentUser.id}/${file.name}`, file, {
                    cacheControl: '3600',
                    upsert: true
                });

            if (error) throw error;
            
            const progressElement = document.querySelector(`[data-file="${file.name}"]`);
            if (progressElement) {
                progressElement.querySelector('.progress-percentage').textContent = '100%';
                progressElement.querySelector('.progress-fill').style.width = '100%';
                setTimeout(() => {
                    progressElement.style.animation = 'fadeOut 0.4s ease forwards';
                    setTimeout(() => progressElement.remove(), 400);
                }, 600);
            }

        } catch (error) {
            showToast(`Error uploading ${file.name}: ${error.message}`, 'error');
            const progressElement = document.querySelector(`[data-file="${file.name}"]`);
            if (progressElement) {
                progressElement.style.borderColor = 'var(--error)';
                progressElement.querySelector('.progress-percentage').textContent = 'Failed';
                progressElement.querySelector('.progress-percentage').style.color = 'var(--error)';
            }
        }
    });

    await Promise.all(uploads);
    
    setTimeout(() => {
        if (!progressList.children.length) {
            progressSection.style.display = 'none';
        }
    }, 500);

    showToast(`${files.length} file(s) uploaded successfully`);
    loadFiles();
}

// Event Listeners
document.addEventListener('DOMContentLoaded', async () => {
    // Common elements
    const authForm = document.getElementById('auth-section');
    const authLoginBtn = document.getElementById('login-btn');
    const authSignupBtn = document.getElementById('signup-btn');
    
    // If we're on the login page
    if (authForm && authLoginBtn && authSignupBtn) {
        authForm.addEventListener('submit', (e) => {
            e.preventDefault();
        });

        authLoginBtn.addEventListener('click', () => handleAuth(true));
        authSignupBtn.addEventListener('click', () => handleAuth(false));

        const passwordInput = document.getElementById('password');
        if (passwordInput) {
            passwordInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') {
                    handleAuth(true);
                }
            });
        }

        // Check if already logged in
        try {
            const { data: { user } } = await supabaseClient.auth.getUser();
            if (user) {
                window.location.href = 'files.html';
                return;
            }
        } catch (e) {
            // Not logged in
        }

        return;
    }

    // Files page
    if (!await checkAuth()) return;

    // Mobile menu toggle
    const mobileMenuBtn = document.getElementById('mobile-menu-btn');
    const headerNav = document.getElementById('header-nav');
    if (mobileMenuBtn && headerNav) {
        mobileMenuBtn.addEventListener('click', () => {
            headerNav.classList.toggle('open');
            const icon = mobileMenuBtn.querySelector('i');
            icon.classList.toggle('fa-bars');
            icon.classList.toggle('fa-times');
        });

        // Close menu when clicking outside
        document.addEventListener('click', (e) => {
            if (!headerNav.contains(e.target) && !mobileMenuBtn.contains(e.target)) {
                headerNav.classList.remove('open');
                const icon = mobileMenuBtn.querySelector('i');
                icon.classList.add('fa-bars');
                icon.classList.remove('fa-times');
            }
        });
    }

    // Search functionality
    const searchInput = document.getElementById('search-input');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            clearTimeout(searchTimeout);
            searchTimeout = setTimeout(() => {
                loadFiles(e.target.value, document.getElementById('sort-select').value);
            }, 300);
        });
    }

    // Sort functionality
    const sortSelect = document.getElementById('sort-select');
    if (sortSelect) {
        sortSelect.addEventListener('change', (e) => {
            loadFiles(document.getElementById('search-input').value, e.target.value);
        });
    }

    // Upload area
    const uploadArea = document.getElementById('upload-area');
    const fileInput = document.getElementById('file-input');
    const browseBtn = document.getElementById('browse-btn');
    
    if (uploadArea && fileInput && browseBtn) {
        uploadArea.addEventListener('dragover', (e) => {
            e.preventDefault();
            uploadArea.classList.add('drag-over');
        });

        uploadArea.addEventListener('dragleave', () => {
            uploadArea.classList.remove('drag-over');
        });

        uploadArea.addEventListener('drop', (e) => {
            e.preventDefault();
            uploadArea.classList.remove('drag-over');
            handleUpload(e.dataTransfer.files);
        });

        browseBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            fileInput.click();
        });

        uploadArea.addEventListener('click', (e) => {
            if (e.target === uploadArea || uploadArea.contains(e.target)) {
                if (e.target !== browseBtn && !browseBtn.contains(e.target)) {
                    fileInput.click();
                }
            }
        });

        fileInput.addEventListener('change', () => {
            if (fileInput.files.length) handleUpload(fileInput.files);
        });
    }

    // Modal close buttons
    document.querySelectorAll('#close-preview, #preview-modal').forEach(element => {
        element.addEventListener('click', (e) => {
            if (e.target === element) {
                document.getElementById('preview-modal').classList.remove('active');
            }
        });
    });

    // Close modals on Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            document.querySelectorAll('.modal.active').forEach(modal => {
                modal.classList.remove('active');
            });
        }
    });

    // Minimize upload section
    const minimizeUpload = document.getElementById('minimize-upload');
    if (minimizeUpload) {
        minimizeUpload.addEventListener('click', () => {
            document.getElementById('upload-progress-section').style.display = 'none';
        });
    }

    // Logout
    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', handleLogout);
    }

    // Initial load
    loadFiles();
});
