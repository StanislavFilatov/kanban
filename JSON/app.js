// app.js — полная версия с таймером учёта времени, отчётом и ПОДЗАДАЧАМИ

const START_PROJECT_DATE = new Date();
START_PROJECT_DATE.setHours(0, 0, 0, 0);

let currentTaskFilter = 'all';
let isRendering = false;
let renderScheduled = false;
let notificationsUpdateInterval = null;

// ========== ТОСТЫ ==========
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    let icon = 'ℹ️';
    if (type === 'success') icon = '✅';
    else if (type === 'error') icon = '❌';
    else if (type === 'warning') icon = '⚠️';
    
    toast.innerHTML = `
        <div class="toast-icon">${icon}</div>
        <div class="toast-content">${escapeHtml(message)}</div>
        <div class="toast-close">✕</div>
    `;
    
    container.appendChild(toast);
    
    const closeBtn = toast.querySelector('.toast-close');
    closeBtn.addEventListener('click', () => {
        toast.remove();
    });
    
    setTimeout(() => {
        toast.remove();
    }, 4000);
}

// Глобальный колбэк для достижений (вызывается из db.js)
window._onAchievement = async (title) => {
    const settings = await DB.getNotificationSettings();
    if (settings?.achievement === true) {
        showToast(`🎉 Новое достижение: ${title}!`, 'success');
    }
};

document.addEventListener('DOMContentLoaded', async () => {
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];
    const taskDateInput = document.getElementById('task-start-date');
    if (taskDateInput) taskDateInput.value = todayStr;

    try {
        await DB.init();
        initAuthSystem();
        await applySavedTheme();
        await applySavedTabs();
        initFilters();
        initModal();
        initTeamSystem();
        initProfileEdit();
        initTaskFilter();
        initNotifications();
        
        scheduleRender();
        
        const observer = new MutationObserver(() => updateBoardStats());
        observer.observe(document.getElementById('main-app-container'), { attributes: true, subtree: true, attributeFilter: ['class'] });
    } catch (err) {
        console.error("Ошибка запуска приложения:", err);
        showToast("Ошибка запуска приложения", "error");
    }
});

async function scheduleRender() {
    if (isRendering) {
        renderScheduled = true;
        return;
    }
    isRendering = true;
    try {
        await renderApp();
    } finally {
        isRendering = false;
        if (renderScheduled) {
            renderScheduled = false;
            scheduleRender();
        }
    }
}

async function checkDeadlines() {
    if (!DB.currentUser) return;
    if (window._deadlinesNotified) return;

    const tasks = await DB.getCachedTasks();
    if (!Array.isArray(tasks)) return;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const notifications = [];
    tasks.forEach(task => {
        if (task.status === 'done') return;
        const startDate = new Date(task.startdate);
        startDate.setHours(0, 0, 0, 0);
        const endDate = new Date(startDate);
        endDate.setDate(endDate.getDate() + (task.duration || 1));
        const daysLeft = Math.ceil((endDate - today) / (1000 * 3600 * 24));
        if (daysLeft <= 1 && daysLeft >= 0) {
            notifications.push(`⚠️ Задача "${task.title}" заканчивается ${daysLeft === 0 ? 'сегодня' : 'завтра'}!`);
        } else if (daysLeft < 0 && task.status !== 'done') {
            notifications.push(`❗ Задача "${task.title}" просрочена на ${-daysLeft} дн.`);
        }
    });
    
    if (notifications.length > 0) {
        const message = notifications.join('\n');
        const settings = await DB.getNotificationSettings();
        if (settings?.deadline === true) {
            showToast(message, 'warning');
        }
    }
    
    window._deadlinesNotified = true;
}

function initTaskFilter() {
    const filterPersonal = document.getElementById('filter-personal-tasks');
    const filterTeam = document.getElementById('filter-team-tasks');
    const filterAll = document.getElementById('filter-all-tasks');
    
    filterPersonal?.addEventListener('click', () => {
        currentTaskFilter = 'personal';
        updateFilterButtonsActive();
        scheduleRender();
    });
    filterTeam?.addEventListener('click', () => {
        currentTaskFilter = 'team';
        updateFilterButtonsActive();
        scheduleRender();
    });
    filterAll?.addEventListener('click', () => {
        currentTaskFilter = 'all';
        updateFilterButtonsActive();
        scheduleRender();
    });
}

function updateFilterButtonsActive() {
    const btnPersonal = document.getElementById('filter-personal-tasks');
    const btnTeam = document.getElementById('filter-team-tasks');
    const btnAll = document.getElementById('filter-all-tasks');
    btnPersonal?.classList.toggle('active-filter', currentTaskFilter === 'personal');
    btnTeam?.classList.toggle('active-filter', currentTaskFilter === 'team');
    btnAll?.classList.toggle('active-filter', currentTaskFilter === 'all');
}

async function getTasksForFilter() {
    if (!DB.currentUser) return [];
    let allTasks = await DB.getCachedTasks();
    if (!Array.isArray(allTasks)) return [];
    if (currentTaskFilter === 'all') return allTasks;
    if (currentTaskFilter === 'personal') {
        return allTasks.filter(task => task.scope === 'personal');
    }
    if (currentTaskFilter === 'team') {
        return allTasks.filter(task => task.scope === 'team');
    }
    return [];
}

async function updateBoardStats() {
    const tasks = await getTasksForFilter();
    if (!Array.isArray(tasks)) return;
    const todoCount = tasks.filter(t => t.status === 'todo').length;
    const progressCount = tasks.filter(t => t.status === 'progress').length;
    const doneCount = tasks.filter(t => t.status === 'done').length;
    const todoEl = document.getElementById('stat-todo-count');
    const progressEl = document.getElementById('stat-progress-count');
    const doneEl = document.getElementById('stat-done-count');
    if (todoEl) todoEl.innerText = todoCount;
    if (progressEl) progressEl.innerText = progressCount;
    if (doneEl) doneEl.innerText = doneCount;
    await renderProjectProgress();
}

async function renderProjectProgress() {
    const container = document.getElementById('project-progress-container');
    if (!container) return;
    const tasks = await getTasksForFilter();
    if (!tasks.length) {
        container.innerHTML = '<div class="project-progress"><div class="progress-label"><span>Прогресс проекта</span><span>0%</span></div><div class="progress-bar-container"><div class="progress-bar-fill" style="width:0%"></div></div></div>';
        return;
    }
    const total = tasks.length;
    const done = tasks.filter(t => t.status === 'done').length;
    const percent = Math.round((done / total) * 100);
    container.innerHTML = `
        <div class="project-progress">
            <div class="progress-label">
                <span>📊 Прогресс проекта</span>
                <span>${percent}% (${done}/${total})</span>
            </div>
            <div class="progress-bar-container">
                <div class="progress-bar-fill" style="width: ${percent}%"></div>
            </div>
        </div>
    `;
}

function initTeamSystem() {}

async function addFriendHandler() {
    const input = document.getElementById('friend-username-input');
    const friendName = input.value.trim();
    if (!friendName) return showToast('Введите имя коллеги!', 'warning');
    if (friendName === DB.currentUser) return showToast('Нельзя добавить себя!', 'warning');
    const accountExists = await DB.getUser(friendName);
    if (!accountExists) return showToast(`Пользователь "${friendName}" не найден!`, 'error');
    const success = await DB.addFriend(DB.currentUser, friendName);
    if (success) {
        await DB.addLog('Команда', `Пользователь [${friendName}] добавлен в команду.`);
        input.value = '';
        scheduleRender();
        showToast(`${friendName} добавлен!`, 'success');
    } else {
        showToast('Уже в команде!', 'warning');
    }
}

async function renderNotificationSettings() {
    const container = document.getElementById('notifications-settings-container');
    if (!container) return;
    
    let settings = await DB.getNotificationSettings();
    const items = [
        { id: 'newTask', label: '📋 Новые задачи', desc: 'Когда создаётся задача, где вы ответственный' },
        { id: 'deadline', label: '⏰ Дедлайны', desc: 'За день до окончания и при просрочке' },
        { id: 'comment', label: '💬 Комментарии и упоминания', desc: 'Новые комментарии к вашим задачам и @упоминания' },
        { id: 'achievement', label: '🏆 Достижения', desc: 'Когда вы получаете новый бейдж' },
        { id: 'taskMoved', label: '🔄 Перемещение задач', desc: 'Когда задачу, где вы ответственный, переместили' },
        { id: 'taskEdited', label: '✏️ Редактирование задач', desc: 'Когда изменили задачу, где вы ответственный' }
    ];
    
    let html = '';
    for (const item of items) {
        const isChecked = settings[item.id] === true;
        html += `
            <label class="notify-setting-item">
                <div class="notify-setting-info">
                    <span class="notify-setting-label">${item.label}</span>
                    <span class="notify-setting-desc">${item.desc}</span>
                </div>
                <div class="notify-setting-switch">
                    <input type="checkbox" class="notify-checkbox" data-setting="${item.id}" ${isChecked ? 'checked' : ''}>
                    <span class="switch-slider"></span>
                </div>
            </label>
        `;
    }
    container.innerHTML = html;
    
    document.querySelectorAll('.notify-checkbox').forEach(cb => {
        cb.addEventListener('change', async (e) => {
            const settingId = e.target.dataset.setting;
            const isChecked = e.target.checked;
            const currentSettings = await DB.getNotificationSettings();
            currentSettings[settingId] = isChecked;
            await DB.updateNotificationSettings(currentSettings);
            showToast(`Настройка "${settingId}" сохранена`, 'success');
        });
    });
}

function initProfileEdit() {
    const avatarBtn = document.getElementById('user-avatar-initials');
    const modal = document.getElementById('profile-modal');
    const closeBtn = document.getElementById('profile-modal-close');
    const saveBtn = document.getElementById('profile-save-btn');
    
    const profileTabBtns = modal.querySelectorAll('.tab-edit-btn');
    profileTabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const tabName = btn.dataset.profileTab;
            profileTabBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            modal.querySelectorAll('.edit-tab-panel').forEach(panel => panel.classList.remove('active'));
            document.getElementById(`profile-tab-${tabName}`).classList.add('active');
            if (tabName === 'notifications') {
                renderNotificationSettings();
            }
        });
    });
    
    avatarBtn?.addEventListener('click', async () => {
        const user = await DB.getUser(DB.currentUser);
        if (!user) return;
        document.getElementById('profile-username').value = user.username;
        document.getElementById('profile-bio').value = user.bio || '';
        document.getElementById('profile-password').value = '';
        document.getElementById('profile-emoji').value = user.avataremoji || '🧑‍💻';
        document.getElementById('profile-avatar-color').value = user.avatarcolor || '#6366f1';
        
        await renderAchievementsInProfileTab();
        await renderNotificationSettings();
        
        modal.classList.add('open');
        document.querySelector('#profile-modal .tab-edit-btn[data-profile-tab="profile"]').click();
    });
    
    closeBtn?.addEventListener('click', () => modal.classList.remove('open'));
    saveBtn?.addEventListener('click', async () => {
        const newBio = document.getElementById('profile-bio').value.trim();
        const newPass = document.getElementById('profile-password').value.trim();
        const newEmoji = document.getElementById('profile-emoji').value.trim();
        const newAvatarColor = document.getElementById('profile-avatar-color').value;
        const updates = { bio: newBio, avatarEmoji: newEmoji, avatarColor: newAvatarColor };
        if (newPass) updates.password = newPass;
        await DB.updateUserProfile(DB.currentUser, updates);
        await DB.addLog('Профиль', `Пользователь [${DB.currentUser}] обновил профиль.`);
        modal.classList.remove('open');
        document.getElementById('user-profile-bio').innerText = newBio || 'Разработчик';
        const avatarSpan = document.getElementById('user-avatar-initials');
        avatarSpan.innerText = newEmoji;
        avatarSpan.style.backgroundColor = newAvatarColor;
        
        scheduleRender();
        showToast('Профиль обновлён!', 'success');
    });
}

async function renderAchievementsInProfileTab() {
    const container = document.getElementById('profile-achievements-container');
    if (!container) return;
    
    const achievements = await DB.getUserAchievements();
    const definitions = DB.getAllAchievementsDefinitions();
    const achievedIds = new Set(achievements.map(a => a.id));
    
    if (definitions.length === 0) {
        container.innerHTML = '<div style="text-align:center; padding:1rem;">Нет доступных достижений</div>';
        return;
    }
    
    let html = '';
    for (const def of definitions) {
        const achieved = achievedIds.has(def.id);
        const earnedAt = achievements.find(a => a.id === def.id)?.earnedAt;
        const dateStr = earnedAt ? new Date(earnedAt).toLocaleDateString('ru-RU') : '';
        html += `
            <div class="achievement-card ${achieved ? 'achieved' : ''}">
                <div class="achievement-icon">${def.icon}</div>
                <div class="achievement-info">
                    <div class="achievement-name">${def.name}</div>
                    <div class="achievement-desc">${def.description}</div>
                    ${achieved ? `<div class="achievement-date">Получено: ${dateStr}</div>` : '<div class="achievement-date" style="color:var(--text-muted);">Ещё не получено</div>'}
                </div>
            </div>
        `;
    }
    container.innerHTML = html;
}

async function renderAssigneeCheckboxes(containerId, selectedArray = [], scope = 'team', isEditable = true) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const myAccount = await DB.getUser(DB.currentUser);
    const friends = myAccount?.friends || [];
    let allUsers = [DB.currentUser, ...friends];
    if (scope === 'personal') allUsers = [DB.currentUser];
    container.innerHTML = '';
    allUsers.forEach(user => {
        const isChecked = selectedArray.includes(user);
        const chip = document.createElement('label');
        chip.className = 'assignee-chip';
        if (isChecked) chip.classList.add('selected');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = user;
        cb.checked = isChecked;
        if (!isEditable || scope === 'personal') {
            cb.disabled = true;
            chip.style.opacity = '0.7';
            chip.style.cursor = 'default';
        } else {
            cb.addEventListener('change', (e) => {
                if (e.target.checked) chip.classList.add('selected');
                else chip.classList.remove('selected');
            });
        }
        const span = document.createElement('span');
        span.textContent = user;
        chip.appendChild(cb);
        chip.appendChild(span);
        container.appendChild(chip);
    });
}

function initModal() {
    const modal = document.getElementById('full-edit-modal');
    document.getElementById('full-modal-cancel')?.addEventListener('click', () => modal.classList.remove('open'));
    document.getElementById('full-modal-save')?.addEventListener('click', async () => {
        const id = document.getElementById('full-edit-task-id').value;
        const tasks = await DB.getCachedTasks();
        const task = tasks.find(t => t.id === id);
        if (!task) return;
        
        if (task.owner !== DB.currentUser) {
            showToast('Только автор может редактировать задачу!', 'error');
            modal.classList.remove('open');
            return;
        }
        
        const title = document.getElementById('full-edit-title').value;
        const desc = document.getElementById('full-edit-desc').value;
        const startDate = document.getElementById('full-edit-start-date').value;
        let duration = parseInt(document.getElementById('full-edit-duration').value);
        const priority = document.getElementById('full-edit-priority').value;
        const category = document.getElementById('full-edit-category').value;
        let assignedToArray = Array.from(document.querySelectorAll('#full-edit-assignees-container input:checked')).map(cb => cb.value);
        const status = document.getElementById('full-edit-status').value;
        const scope = document.getElementById('full-edit-scope').value;
        
        if (!title || !startDate) return showToast('Укажите название и дату!', 'warning');
        if (isNaN(duration) || duration <= 0) duration = 1;
        
        let finalAssignees = assignedToArray;
        if (scope === 'personal') finalAssignees = [task.owner];
        if (finalAssignees.length === 0) return showToast('Выберите хотя бы одного ответственного!', 'warning');
        
        const success = await DB.updateTask(id, { title, desc, startDate, duration, priority, category, assignedToArray: finalAssignees, status, scope });
        if (success) {
            modal.classList.remove('open');
            scheduleRender();
            const settings = await DB.getNotificationSettings();
            if (settings?.taskEdited === true) {
                showToast(`Задача "${title}" отредактирована`, 'info');
            } else {
                showToast('Задача обновлена', 'success');
            }
        } else {
            showToast('Не удалось обновить задачу', 'error');
        }
    });
    
    const tabBtns = document.querySelectorAll('.tab-edit-btn');
    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const tabId = btn.dataset.tabEdit;
            document.querySelectorAll('.tab-edit-btn').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.edit-tab-panel').forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            const targetPanel = document.getElementById(`edit-${tabId}-tab`);
            if (targetPanel) targetPanel.classList.add('active');
        });
    });
}

async function renderComments(taskId) {
    const container = document.getElementById('task-comments-container');
    if (!container) return;
    const comments = await DB.getComments(taskId);
    if (!comments.length) {
        container.innerHTML = '<div class="comment-item" style="text-align:center; color:var(--text-muted);">Нет комментариев. Будьте первым!</div>';
        return;
    }
    container.innerHTML = '';
    comments.forEach(comment => {
        const date = new Date(comment.created_at);
        const timeStr = date.toLocaleString('ru-RU');
        const div = document.createElement('div');
        div.className = 'comment-item';
        div.innerHTML = `
            <div class="comment-header">
                <span class="comment-author">👤 ${escapeHtml(comment.user_id)}</span>
                <span class="comment-time">${escapeHtml(timeStr)}</span>
            </div>
            <div class="comment-text">${escapeHtml(comment.text)}</div>
        `;
        container.appendChild(div);
    });
}

// ========== ВРЕМЯ В СТАТУСАХ (ГРАФИК) ==========
function computeTimeInStatuses(task) {
    if (!task) return { todoDays: 0, progressDays: 0, doneDays: 0 };
    
    const statusMap = { todo: 'Нужно сделать', progress: 'В работе', done: 'Готово' };
    let timeInStatus = { todo: 0, progress: 0, done: 0 };
    
    let creationDate = null;
    if (task.historylogs && task.historylogs.length > 0) {
        const createLog = task.historylogs.find(log => log.action === 'Создание задачи');
        if (createLog) {
            const [day, month, year] = createLog.time.split(/[.,: ]/);
            if (day && month && year) {
                creationDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
                creationDate.setHours(0, 0, 0, 0);
            }
        }
    }
    if (!creationDate) {
        creationDate = new Date(task.startdate);
        creationDate.setHours(0, 0, 0, 0);
    }
    
    const transitions = [];
    if (task.historylogs && Array.isArray(task.historylogs)) {
        for (const log of task.historylogs) {
            if (log.action === 'Перемещение' && log.details && log.details.includes('Статус:')) {
                const match = log.details.match(/Статус:\s*(.+?)\s*→\s*(.+)/);
                if (match) {
                    let fromStatus = null, toStatus = null;
                    for (let [code, name] of Object.entries(statusMap)) {
                        if (name === match[1].trim()) fromStatus = code;
                        if (name === match[2].trim()) toStatus = code;
                    }
                    if (fromStatus && toStatus) {
                        const [day, month, year] = log.time.split(/[.,: ]/);
                        if (day && month && year) {
                            let date = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
                            date.setHours(0, 0, 0, 0);
                            transitions.push({ from: fromStatus, to: toStatus, date });
                        }
                    }
                }
            }
        }
    }
    transitions.sort((a, b) => a.date - b.date);
    
    if (transitions.length === 0) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const days = Math.max(0, Math.ceil((today - creationDate) / (1000 * 3600 * 24)));
        timeInStatus[task.status] = days;
        return {
            todoDays: timeInStatus.todo,
            progressDays: timeInStatus.progress,
            doneDays: timeInStatus.done
        };
    }
    
    let lastDate = creationDate;
    let currentStatus = transitions[0].from;
    
    for (let i = 0; i < transitions.length; i++) {
        const trans = transitions[i];
        const nextDate = trans.date;
        if (nextDate > lastDate) {
            const days = Math.ceil((nextDate - lastDate) / (1000 * 3600 * 24));
            if (days > 0) timeInStatus[currentStatus] += days;
        }
        currentStatus = trans.to;
        lastDate = nextDate;
    }
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (today > lastDate) {
        const days = Math.ceil((today - lastDate) / (1000 * 3600 * 24));
        if (days > 0) timeInStatus[currentStatus] += days;
    }
    
    return {
        todoDays: timeInStatus.todo,
        progressDays: timeInStatus.progress,
        doneDays: timeInStatus.done
    };
}

let statusChartInstance = null;

function parseDateFromLog(timeStr) {
    if (!timeStr) return null;
    const parts = timeStr.split(',');
    if (parts.length < 2) return null;
    const datePart = parts[0].trim();
    const timePart = parts[1].trim();
    const dateParts = datePart.split('.');
    if (dateParts.length !== 3) return null;
    const day = parseInt(dateParts[0], 10);
    const month = parseInt(dateParts[1], 10) - 1;
    const year = parseInt(dateParts[2], 10);
    let hours = 0, minutes = 0, seconds = 0;
    const timeSubParts = timePart.split(':');
    if (timeSubParts.length >= 2) {
        hours = parseInt(timeSubParts[0], 10);
        minutes = parseInt(timeSubParts[1], 10);
        if (timeSubParts.length >= 3) seconds = parseInt(timeSubParts[2], 10);
    }
    const date = new Date(year, month, day, hours, minutes, seconds);
    date.setHours(0, 0, 0, 0);
    return isNaN(date) ? null : date;
}

function renderStatusTimeChart(task) {
    const canvas = document.getElementById('status-time-chart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    
    const { todoDays, progressDays, doneDays } = computeTimeInStatuses(task);
    const statsDiv = document.getElementById('status-stats');
    if (statsDiv) {
        statsDiv.innerHTML = `📋 Нужно сделать: ${todoDays} дн. &nbsp;| ⚙️ В работе: ${progressDays} дн. &nbsp;| ✅ Готово: ${doneDays} дн.`;
    }
    
    if (statusChartInstance) {
        statusChartInstance.destroy();
    }
    
    statusChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: ['Нужно сделать', 'В работе', 'Готово'],
            datasets: [{
                label: 'Дней в статусе',
                data: [todoDays, progressDays, doneDays],
                backgroundColor: ['#3b82f6', '#f59e0b', '#10b981'],
                borderRadius: 6,
                barPercentage: 0.6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: (ctx) => `${ctx.raw} дн.` } }
            },
            scales: {
                y: { beginAtZero: true, ticks: { stepSize: 1, precision: 0 }, title: { display: true, text: 'Дни' } },
                x: { grid: { display: false } }
            }
        }
    });
}

// ========== ТАЙМЕР УЧЁТА ВРЕМЕНИ ==========
let currentTimerTaskId = null;
let timerUpdateInterval = null;

function formatTime(seconds) {
    if (!seconds || seconds <= 0) return '0м';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (hours > 0) return `${hours}ч ${minutes}м`;
    return `${minutes}м`;
}

async function initTimerTab(taskId) {
    currentTimerTaskId = taskId;
    const totalSec = await DB.getTotalTimeForTask(taskId);
    document.getElementById('timer-total-time').innerText = `Затрачено: ${formatTime(totalSec)}`;
    
    const active = await DB.getActiveSession(taskId);
    const startBtn = document.getElementById('timer-start-btn');
    const stopBtn = document.getElementById('timer-stop-btn');
    if (active) {
        startBtn.disabled = true;
        stopBtn.disabled = false;
        if (timerUpdateInterval) clearInterval(timerUpdateInterval);
        timerUpdateInterval = setInterval(async () => {
            const newTotal = await DB.getTotalTimeForTask(taskId);
            document.getElementById('timer-total-time').innerText = `Затрачено: ${formatTime(newTotal)}`;
        }, 1000);
    } else {
        startBtn.disabled = false;
        stopBtn.disabled = true;
        if (timerUpdateInterval) clearInterval(timerUpdateInterval);
    }
    
    await renderSessionsList(taskId);
    
    startBtn.onclick = async () => {
        const ok = await DB.startTimeSession(taskId);
        if (ok) {
            showToast('Таймер запущен', 'success');
            await initTimerTab(taskId);
            scheduleRender();
        } else {
            showToast('Не удалось запустить таймер', 'error');
        }
    };
    stopBtn.onclick = async () => {
        const ok = await DB.stopTimeSession(taskId);
        if (ok) {
            showToast('Таймер остановлен', 'success');
            await initTimerTab(taskId);
            scheduleRender();
        } else {
            showToast('Нет активной сессии', 'warning');
        }
    };
    
    const manualBtn = document.getElementById('timer-add-manual-btn');
    manualBtn.onclick = () => {
        document.getElementById('manual-time-modal').style.display = 'flex';
    };
    document.getElementById('manual-time-cancel').onclick = () => {
        document.getElementById('manual-time-modal').style.display = 'none';
        document.getElementById('manual-hours').value = '0';
        document.getElementById('manual-minutes').value = '0';
    };
    document.getElementById('manual-time-submit').onclick = async () => {
        const hours = parseFloat(document.getElementById('manual-hours').value) || 0;
        const minutes = parseFloat(document.getElementById('manual-minutes').value) || 0;
        const totalSeconds = hours * 3600 + minutes * 60;
        if (totalSeconds <= 0) {
            showToast('Введите корректное время', 'warning');
            return;
        }
        const ok = await DB.addManualTime(taskId, totalSeconds);
        if (ok) {
            showToast(`Добавлено ${formatTime(totalSeconds)}`, 'success');
            document.getElementById('manual-time-modal').style.display = 'none';
            document.getElementById('manual-hours').value = '0';
            document.getElementById('manual-minutes').value = '0';
            await initTimerTab(taskId);
            scheduleRender();
        } else {
            showToast('Ошибка добавления времени', 'error');
        }
    };
}

async function renderSessionsList(taskId) {
    const container = document.getElementById('timer-sessions-list');
    if (!container) return;
    try {
        const { data, error } = await supabaseClient
            .from('time_sessions')
            .select('*')
            .eq('task_id', taskId)
            .eq('user_id', DB.currentUser)
            .order('start_time', { ascending: false });
        if (error || !data || data.length === 0) {
            container.innerHTML = '<div style="color: var(--text-muted);">Нет записей времени</div>';
            return;
        }
        container.innerHTML = data.map(s => {
            const start = new Date(s.start_time).toLocaleString();
            const end = s.end_time ? new Date(s.end_time).toLocaleString() : '—';
            const dur = formatTime(s.duration_seconds || 0);
            return `<div style="border-bottom:1px solid var(--border); padding:6px 0;">
                <b>${dur}</b> – ${start} → ${end}
            </div>`;
        }).join('');
    } catch (err) {
        console.error('renderSessionsList error:', err);
        container.innerHTML = '<div>Ошибка загрузки сессий</div>';
    }
}

// ========== ПОДЗАДАЧИ ==========
async function renderSubtasks(taskId) {
    const container = document.getElementById('subtasks-list');
    if (!container) return;
    const subtasks = await DB.getSubtasks(taskId);
    if (!subtasks.length) {
        container.innerHTML = '<div style="color: var(--text-muted); text-align: center; padding: 1rem;">Нет подзадач. Добавьте первую!</div>';
        return;
    }
    let html = '';
    for (const sub of subtasks) {
        html += `
            <div class="subtask-item" data-id="${sub.id}" style="display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem; border-bottom: 1px solid var(--border);">
                <input type="checkbox" class="subtask-checkbox" ${sub.completed ? 'checked' : ''} style="width: 18px; height: 18px; cursor: pointer;">
                <input type="text" class="subtask-title" value="${escapeHtml(sub.title)}" style="flex: 1; background: transparent; border: none; color: var(--text-primary); ${sub.completed ? 'text-decoration: line-through; opacity: 0.7;' : ''}">
                <button class="subtask-delete-btn" style="background: none; border: none; cursor: pointer; color: var(--danger);">🗑️</button>
            </div>
        `;
    }
    container.innerHTML = html;
    
    // Обработчики
    container.querySelectorAll('.subtask-checkbox').forEach(cb => {
        cb.addEventListener('change', async (e) => {
            e.stopPropagation();
            const div = cb.closest('.subtask-item');
            const id = parseInt(div.dataset.id);
            const completed = cb.checked;
            await DB.toggleSubtask(id, completed);
            await renderSubtasks(taskId);
            scheduleRender(); // обновить карточку
        });
    });
    
    container.querySelectorAll('.subtask-title').forEach(input => {
        input.addEventListener('blur', async (e) => {
            const div = input.closest('.subtask-item');
            const id = parseInt(div.dataset.id);
            const newTitle = input.value.trim();
            if (newTitle) {
                await DB.updateSubtaskTitle(id, newTitle);
                await renderSubtasks(taskId);
                scheduleRender();
            }
        });
        input.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') input.blur();
        });
    });
    
    container.querySelectorAll('.subtask-delete-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const div = btn.closest('.subtask-item');
            const id = parseInt(div.dataset.id);
            if (confirm('Удалить подзадачу?')) {
                await DB.deleteSubtask(id);
                await renderSubtasks(taskId);
                scheduleRender();
            }
        });
    });
}

// ========== @-УПОМИНАНИЯ ==========
let mentionTimeout = null;
let currentMentionStart = -1;
let currentCommentTaskId = null;

function initMentionSuggestions() {
    const commentInput = document.getElementById('new-comment-text');
    const suggestionsDiv = document.getElementById('mention-suggestions');
    if (!commentInput || !suggestionsDiv) return;

    commentInput.removeEventListener('input', handleMentionInput);
    commentInput.removeEventListener('blur', handleMentionBlur);
    
    function handleMentionInput() {
        const cursorPos = commentInput.selectionStart;
        const text = commentInput.value;
        let atPos = -1;
        for (let i = cursorPos - 1; i >= 0; i--) {
            if (text[i] === '@') {
                atPos = i;
                break;
            }
            if (text[i] === ' ' || text[i] === '\n') break;
        }
        if (atPos !== -1 && (atPos === cursorPos - 1 || /[a-zA-Zа-яА-Я0-9_]/.test(text[atPos+1]))) {
            currentMentionStart = atPos;
            const query = text.substring(atPos + 1, cursorPos).toLowerCase();
            (async () => {
                const myAccount = await DB.getUser(DB.currentUser);
                const friends = myAccount?.friends || [];
                const allUsers = [DB.currentUser, ...friends];
                const filtered = allUsers.filter(u => u.toLowerCase().includes(query) && u !== DB.currentUser);
                if (filtered.length > 0) {
                    suggestionsDiv.innerHTML = '';
                    filtered.forEach(user => {
                        const item = document.createElement('div');
                        item.className = 'mention-suggestion-item';
                        item.textContent = user;
                        item.addEventListener('click', () => {
                            const beforeAt = text.substring(0, currentMentionStart);
                            const afterCursor = text.substring(cursorPos);
                            const newText = beforeAt + '@' + user + ' ' + afterCursor;
                            commentInput.value = newText;
                            suggestionsDiv.style.display = 'none';
                            commentInput.focus();
                            commentInput.selectionStart = commentInput.selectionEnd = beforeAt.length + user.length + 2;
                            currentMentionStart = -1;
                        });
                        suggestionsDiv.appendChild(item);
                    });
                    const rect = commentInput.getBoundingClientRect();
                    const modalContent = document.querySelector('#full-edit-modal .modal-content');
                    const offset = modalContent ? modalContent.getBoundingClientRect().top : 0;
                    suggestionsDiv.style.display = 'block';
                    suggestionsDiv.style.left = rect.left + 'px';
                    suggestionsDiv.style.top = (rect.bottom - 100) + 'px';
                } else {
                    suggestionsDiv.style.display = 'none';
                }
            })();
        } else {
            suggestionsDiv.style.display = 'none';
            currentMentionStart = -1;
        }
    }
    
    function handleMentionBlur() {
        setTimeout(() => { suggestionsDiv.style.display = 'none'; }, 200);
    }
    
    commentInput.addEventListener('input', handleMentionInput);
    commentInput.addEventListener('blur', handleMentionBlur);
}

// ========== УВЕДОМЛЕНИЯ ==========
async function renderNotifications() {
    const panel = document.getElementById('notifications-list');
    if (!panel) return;
    const notifications = await DB.getNotifications(true);
    const badge = document.getElementById('notifications-badge');
    if (badge) {
        const count = notifications.length;
        badge.innerText = count > 99 ? '99+' : count;
        badge.style.display = count ? 'inline-block' : 'none';
    }
    if (notifications.length === 0) {
        panel.innerHTML = '<div class="notification-item" style="text-align:center;">Нет новых уведомлений</div>';
        return;
    }
    panel.innerHTML = '';
    for (const notif of notifications) {
        const div = document.createElement('div');
        div.className = `notification-item ${notif.is_read ? '' : 'unread'}`;
        div.innerHTML = `
            <div style="display:flex; justify-content:space-between;">
                <span>${escapeHtml(notif.message)}</span>
                <span style="font-size:0.6rem; color:var(--text-muted);">${new Date(notif.created_at).toLocaleTimeString()}</span>
            </div>
        `;
        div.addEventListener('click', async () => {
            await DB.markNotificationAsRead(notif.id);
            await renderNotifications();
            if (typeof openFullEditModal === 'function') openFullEditModal(notif.task_id);
        });
        panel.appendChild(div);
    }
}

function updateNotificationBadge() {
    renderNotifications();
}

function initNotifications() {
    const btn = document.getElementById('notifications-btn');
    const panel = document.getElementById('notifications-panel');
    const markAllBtn = document.getElementById('mark-all-notifications-read');
    if (!btn || !panel) return;
    
    const newBtn = btn.cloneNode(true);
    btn.parentNode.replaceChild(newBtn, btn);
    
    newBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isVisible = panel.style.display === 'block';
        panel.style.display = isVisible ? 'none' : 'block';
        renderNotifications();
    });
    
    document.addEventListener('click', (e) => {
        if (!newBtn.contains(e.target) && !panel.contains(e.target)) {
            panel.style.display = 'none';
        }
    });
    
    if (markAllBtn) {
        const newMarkBtn = markAllBtn.cloneNode(true);
        markAllBtn.parentNode.replaceChild(newMarkBtn, markAllBtn);
        newMarkBtn.addEventListener('click', async () => {
            await DB.markAllNotificationsAsRead();
            renderNotifications();
            showToast('Все уведомления отмечены прочитанными', 'info');
        });
    }
    
    if (notificationsUpdateInterval) clearInterval(notificationsUpdateInterval);
    notificationsUpdateInterval = setInterval(() => {
        if (DB.currentUser && document.getElementById('main-app-container') && 
            !document.getElementById('main-app-container').classList.contains('hidden')) {
            renderNotifications();
        }
    }, 10000);
    
    renderNotifications();
}

async function openFullEditModal(taskId) {
    const tasks = await DB.getCachedTasks();
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    const isAuthor = (task.owner === DB.currentUser);
    const isAssignee = task.assignedtoarray && task.assignedtoarray.includes(DB.currentUser);
    const canEdit = isAuthor;
    const canComment = isAuthor || isAssignee;

    if (!canComment && !canEdit) {
        showToast('У вас нет доступа к этой задаче', 'error');
        return;
    }

    currentCommentTaskId = taskId;

    document.getElementById('full-edit-task-id').value = task.id;
    document.getElementById('full-edit-title').value = task.title;
    document.getElementById('full-edit-desc').value = task.description || '';
    document.getElementById('full-edit-start-date').value = task.startdate;
    document.getElementById('full-edit-duration').value = task.duration;
    document.getElementById('full-edit-priority').value = task.priority;
    document.getElementById('full-edit-category').value = task.category || '';
    document.getElementById('full-edit-status').value = task.status;
    document.getElementById('full-edit-scope').value = task.scope || 'team';
    
    await renderAssigneeCheckboxes('full-edit-assignees-container', task.assignedtoarray || [], task.scope, canEdit);
    
    const editFields = ['full-edit-title', 'full-edit-desc', 'full-edit-start-date', 'full-edit-duration', 
                        'full-edit-priority', 'full-edit-category', 'full-edit-status', 'full-edit-scope'];
    editFields.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.disabled = !canEdit;
    });
    
    const saveBtn = document.getElementById('full-modal-save');
    if (saveBtn) saveBtn.style.display = canEdit ? 'inline-block' : 'none';
    
    renderStatusTimeChart(task);
    
    await renderComments(task.id);
    initMentionSuggestions();
    
    const addCommentBtn = document.getElementById('add-comment-btn');
    const commentTextarea = document.getElementById('new-comment-text');
    if (addCommentBtn) {
        const newBtn = addCommentBtn.cloneNode(true);
        addCommentBtn.parentNode.replaceChild(newBtn, addCommentBtn);
        if (canComment) {
            newBtn.addEventListener('click', async () => {
                const text = commentTextarea.value.trim();
                if (!text) {
                    showToast('Введите текст комментария', 'warning');
                    return;
                }
                const success = await DB.addComment(task.id, text);
                if (success) {
                    commentTextarea.value = '';
                    await renderComments(task.id);
                    showToast('Комментарий добавлен', 'success');
                } else {
                    showToast('Ошибка добавления комментария', 'error');
                }
            });
            commentTextarea.disabled = false;
            commentTextarea.placeholder = 'Ваш комментарий... (используйте @ для упоминания)';
        } else {
            newBtn.disabled = true;
            newBtn.title = 'Недостаточно прав для комментирования';
            commentTextarea.disabled = true;
            commentTextarea.placeholder = 'Комментировать могут только автор и ответственные';
        }
    }
    
    // Инициализация вкладки таймера
    await initTimerTab(task.id);
    
    // Инициализация подзадач
    await renderSubtasks(task.id);
    const addSubtaskBtn = document.getElementById('add-subtask-btn');
    const newSubtaskInput = document.getElementById('new-subtask-input');
    if (addSubtaskBtn) {
        const newBtn = addSubtaskBtn.cloneNode(true);
        addSubtaskBtn.parentNode.replaceChild(newBtn, addSubtaskBtn);
        newBtn.onclick = async () => {
            const title = newSubtaskInput.value.trim();
            if (!title) return showToast('Введите название подзадачи', 'warning');
            const success = await DB.addSubtask(task.id, title);
            if (success) {
                newSubtaskInput.value = '';
                await renderSubtasks(task.id);
                scheduleRender();
                showToast('Подзадача добавлена', 'success');
            } else {
                showToast('Ошибка добавления', 'error');
            }
        };
    }
    
    const mainTab = document.querySelector('.tab-edit-btn[data-tab-edit="main"]');
    if (mainTab) {
        document.querySelectorAll('.tab-edit-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.edit-tab-panel').forEach(p => p.classList.remove('active'));
        mainTab.classList.add('active');
        const mainPanel = document.getElementById('edit-main-tab');
        if (mainPanel) mainPanel.classList.add('active');
    }
    
    document.getElementById('full-edit-modal').classList.add('open');
}

function initAuthSystem() {
    const toRegLink = document.getElementById('to-register-link');
    const toLogLink = document.getElementById('to-login-link');
    const loginCard = document.getElementById('login-card');
    const registerCard = document.getElementById('register-card');
    const loginBtn = document.getElementById('login-submit-btn');
    const regBtn = document.getElementById('register-submit-btn');
    const logoutBtn = document.getElementById('logout-submit-btn');

    if (toRegLink) toRegLink.onclick = () => { loginCard.style.display = 'none'; registerCard.style.display = 'flex'; };
    if (toLogLink) toLogLink.onclick = () => { registerCard.style.display = 'none'; loginCard.style.display = 'flex'; };

    if (regBtn) {
        regBtn.onclick = async () => {
            const user = document.getElementById('reg-username').value.trim();
            const pass = document.getElementById('reg-password').value.trim();
            if (!user || !pass) return showToast('Заполните все поля!', 'warning');
            regBtn.disabled = true;
            try {
                const existing = await DB.getUser(user);
                if (existing) {
                    showToast('Логин занят!', 'error');
                    return;
                }
                const ok = await DB.saveUser(user, pass);
                if (ok) {
                    showToast('Аккаунт создан! Войдите.', 'success');
                    if (toLogLink) toLogLink.click();
                } else {
                    showToast('Ошибка создания. Смотри консоль.', 'error');
                }
            } catch (err) {
                console.error(err);
                showToast('Ошибка: ' + err.message, 'error');
            } finally {
                regBtn.disabled = false;
            }
        };
    }

    if (loginBtn) {
        loginBtn.onclick = async () => {
            const user = document.getElementById('login-username').value.trim();
            const pass = document.getElementById('login-password').value.trim();
            const account = await DB.getUser(user);
            if (!account || account.password !== pass) return showToast('Неверный логин или пароль!', 'error');
            DB.currentUser = user;
            DB.invalidateTasksCache();
            DB._logsCache = null;
            await DB.getCachedTasks(true);
            document.getElementById('auth-screen').classList.add('hidden');
            document.getElementById('main-app-container').classList.remove('hidden');
            document.getElementById('user-profile-name').innerText = user;
            document.getElementById('user-profile-bio').innerText = account.bio || 'Разработчик';
            const avatarSpan = document.getElementById('user-avatar-initials');
            avatarSpan.innerText = account.avataremoji || '🧑‍💻';
            avatarSpan.style.backgroundColor = account.avatarcolor || '#6366f1';
            const savedTheme = account.theme || 'dark';
            const validTheme = (savedTheme === 'light') ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', validTheme);
            const toggleBtn = document.getElementById('theme-toggle');
            if (toggleBtn) toggleBtn.innerText = getThemeButtonText(validTheme);
            await DB.addLog('Авторизация', `Пользователь [${user}] вошёл.`);
            
            window._deadlinesNotified = false;
            
            await updateAdminTabVisibility();
            initNotifications();
            
            await scheduleRender();
            updateBoardStats();
            await checkDeadlines();
        };
    }

    if (logoutBtn) {
        logoutBtn.onclick = async () => {
            if (confirm('Выйти?')) {
                await DB.addLog('Деавторизация', `Пользователь [${DB.currentUser}] вышел.`);
                DB.currentUser = null;
                window._deadlinesNotified = false;
                if (notificationsUpdateInterval) clearInterval(notificationsUpdateInterval);
                document.getElementById('main-app-container').classList.add('hidden');
                document.getElementById('auth-screen').classList.remove('hidden');
                document.getElementById('login-username').value = '';
                document.getElementById('login-password').value = '';
                showToast('Вы вышли из системы', 'info');
            }
        };
    }
}

function getThemeButtonText(theme) {
    const map = {
        'dark': '🌙 Темная тема',
        'light': '☀️ Светлая тема'
    };
    return map[theme] || '🌙 Темная тема';
}

function getTimelineRange(tasks) {
    if (!Array.isArray(tasks) || tasks.length === 0) {
        const defaultStart = new Date(); defaultStart.setHours(0,0,0,0);
        const defaultEnd = new Date(defaultStart); defaultEnd.setDate(defaultEnd.getDate()+30);
        return { start: defaultStart, end: defaultEnd };
    }
    let minDate = null, maxDate = null;
    tasks.forEach(task => {
        const taskStart = new Date(task.startdate); taskStart.setHours(0,0,0,0);
        if (isNaN(taskStart.getTime())) return;
        const taskEnd = new Date(taskStart); taskEnd.setDate(taskEnd.getDate() + (task.duration || 1));
        taskEnd.setHours(0,0,0,0);
        if (minDate === null || taskStart < minDate) minDate = new Date(taskStart);
        if (maxDate === null || taskEnd > maxDate) maxDate = new Date(taskEnd);
    });
    if (minDate === null) {
        const defaultStart = new Date(); defaultStart.setHours(0,0,0,0);
        const defaultEnd = new Date(defaultStart); defaultEnd.setDate(defaultEnd.getDate()+30);
        return { start: defaultStart, end: defaultEnd };
    }
    const start = new Date(minDate);
    const end = new Date(maxDate);
    end.setDate(end.getDate()+2);
    return { start, end };
}

async function applySavedTabs() {
    const buttons = document.querySelectorAll('.tab-btn');
    const panels = document.querySelectorAll('.tab-panel');
    const savedTab = await DB.getSetting("activeTab") || 'kanban-personal';
    buttons.forEach(b => b.classList.remove('active'));
    panels.forEach(p => p.classList.remove('active'));
    document.querySelector(`[data-tab="${savedTab}"]`)?.classList.add('active');
    document.getElementById(`tab-${savedTab}`)?.classList.add('active');
    buttons.forEach(btn => {
        btn.addEventListener('click', async () => {
            buttons.forEach(b => b.classList.remove('active'));
            panels.forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            document.getElementById(`tab-${btn.dataset.tab}`)?.classList.add('active');
            await DB.saveSetting('activeTab', btn.dataset.tab);
            updateBoardStats();
            if (btn.dataset.tab === 'analytics') await renderAnalytics();
            if (btn.dataset.tab === 'admin') await renderAdminPanel();
            if (btn.dataset.tab === 'timereport') await renderTimeReport();
        });
    });
    
    await updateAdminTabVisibility();
}

async function updateAdminTabVisibility() {
    const isAdmin = await isCurrentUserAdmin();
    const adminTabBtn = document.querySelector('.tab-btn[data-tab="admin"]');
    if (adminTabBtn) {
        adminTabBtn.style.display = isAdmin ? 'inline-block' : 'none';
    }
}

async function applySavedTheme() {
    const toggleBtn = document.getElementById('theme-toggle');
    let savedTheme = 'dark';
    if (DB.currentUser) {
        const user = await DB.getUser(DB.currentUser);
        savedTheme = user?.theme || 'dark';
    } else {
        savedTheme = await DB.getSetting('theme') || 'dark';
    }
    let validTheme = 'dark';
    if (savedTheme === 'light') validTheme = 'light';
    document.documentElement.setAttribute('data-theme', validTheme);
    if (toggleBtn) toggleBtn.innerText = getThemeButtonText(validTheme);
    
    toggleBtn?.removeEventListener('click', handleThemeToggle);
    toggleBtn?.addEventListener('click', handleThemeToggle);
}

const themeOrder = ['dark', 'light'];

function handleThemeToggle() {
    const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
    let nextIndex = (themeOrder.indexOf(currentTheme) + 1) % themeOrder.length;
    const newTheme = themeOrder[nextIndex];
    document.documentElement.setAttribute('data-theme', newTheme);
    DB.saveSetting('theme', newTheme);
    if (DB.currentUser) {
        DB.updateUserProfile(DB.currentUser, { theme: newTheme });
    }
    const toggleBtn = document.getElementById('theme-toggle');
    if (toggleBtn) toggleBtn.innerText = getThemeButtonText(newTheme);
    scheduleRender();
}

function initFilters() {
    document.getElementById('search-input')?.addEventListener('input', () => scheduleRender());
    document.getElementById('priority-filter')?.addEventListener('change', () => scheduleRender());
}

async function deleteTask(taskId) {
    const tasks = await DB.getCachedTasks();
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    if (task.owner !== DB.currentUser) {
        showToast('Удалить задачу может только автор!', 'error');
        return;
    }
    if (confirm(`Удалить задачу "${task.title}"?`)) {
        const success = await DB.deleteTask(taskId);
        if (success) {
            scheduleRender();
            showToast('Задача удалена', 'success');
        } else {
            showToast('Не удалось удалить задачу', 'error');
        }
    }
}

async function createTask() {
    const title = document.getElementById('task-title').value;
    const startDate = document.getElementById('task-start-date').value;
    let duration = parseInt(document.getElementById('task-duration').value);
    const priority = document.getElementById('task-priority').value;
    const desc = document.getElementById('task-desc').value;
    const category = document.getElementById('task-category').value.trim();
    let assignedToArray = Array.from(document.querySelectorAll('#task-assignees-container input:checked')).map(cb => cb.value);
    const scope = document.getElementById('task-scope').value;
    if (!title || !startDate) return showToast('Укажите название и дату!', 'warning');
    if (desc && desc.length > 500) {
        showToast('Описание не должно превышать 500 символов', 'warning');
        return;
    }
    const today = new Date(); today.setUTCHours(0,0,0,0);
    const selectedDate = new Date(startDate); selectedDate.setUTCHours(0,0,0,0);
    if (selectedDate < today) return showToast('Дата начала не может быть в прошлом!', 'warning');
    if (isNaN(duration) || duration <= 0) duration = 1;
    if (scope === 'personal') assignedToArray = [DB.currentUser];
    if (assignedToArray.length === 0) return showToast('Выберите хотя бы одного ответственного!', 'warning');
    const uniqueId = 'task_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8);
    const newTask = {
        id: uniqueId,
        title, startDate, duration, priority, desc,
        category: category || "Общее",
        status: 'todo',
        assignedToArray: assignedToArray,
        scope: scope
    };
    await DB.addTask(newTask);
    document.getElementById('task-title').value = '';
    document.getElementById('task-desc').value = '';
    document.getElementById('task-category').value = '';
    scheduleRender();
    
    const settings = await DB.getNotificationSettings();
    if (settings?.newTask === true) {
        showToast(`✅ Задача "${title}" создана!`, 'success');
    }
    if (scope === 'personal') document.querySelector('[data-tab="kanban-personal"]')?.click();
    else document.querySelector('[data-tab="kanban-team"]')?.click();
}

async function clearAllLogs() {
    if (confirm('Очистить все свои логи?')) {
        await DB.clearLogs();
        scheduleRender();
        showToast('Логи очищены', 'success');
    }
}

async function renderApp() {
    await renderPersonalKanban();
    await renderTeamKanban();
    await renderTimeline();
    await renderLogs();
    await renderFriendsChips();
    await renderAnalytics();
    await renderAdminPanel();
    await renderProjectProgress();
    const currentScope = document.getElementById('task-scope').value;
    await renderAssigneeCheckboxes('task-assignees-container', [DB.currentUser], currentScope, true);
    updateBoardStats();
    const scopeSelect = document.getElementById('task-scope');
    const oldListener = scopeSelect._listener;
    if (oldListener) scopeSelect.removeEventListener('change', oldListener);
    const newListener = async () => {
        const newScope = document.getElementById('task-scope').value;
        await renderAssigneeCheckboxes('task-assignees-container', [DB.currentUser], newScope, true);
    };
    scopeSelect.addEventListener('change', newListener);
    scopeSelect._listener = newListener;
}

async function renderTimeline() {
    let tasks = await getTasksForFilter();
    if (!Array.isArray(tasks)) tasks = [];
    const search = document.getElementById('search-input')?.value.toLowerCase() || '';
    const priority = document.getElementById('priority-filter')?.value || 'all';
    const filteredTasks = tasks.filter(t => 
        t.status !== 'done' &&
        t.title.toLowerCase().includes(search) && 
        (priority === 'all' || t.priority === priority)
    );
    const scaleHeader = document.getElementById('timeline-days-scale');
    const rowsContainer = document.getElementById('timeline-rows');
    if (!scaleHeader || !rowsContainer) return;
    scaleHeader.innerHTML = '';
    rowsContainer.innerHTML = '';
    const range = getTimelineRange(filteredTasks);
    const totalDaysCount = Math.ceil((range.end - range.start) / (1000*3600*24)) + 1;
    scaleHeader.style.gridTemplateColumns = `repeat(${totalDaysCount}, 1fr)`;
    for (let i=0; i<totalDaysCount; i++) {
        const d = new Date(range.start); d.setDate(d.getDate()+i);
        const dayLabel = document.createElement('span');
        dayLabel.innerText = d.toLocaleDateString('ru-RU', {day:'numeric', month:'numeric'});
        scaleHeader.appendChild(dayLabel);
    }
    filteredTasks.forEach(task => {
        const row = document.createElement('div'); row.className = 'timeline-row';
        const taskStart = new Date(task.startdate); taskStart.setHours(0,0,0,0);
        const startDayIndex = Math.floor((taskStart - range.start) / (1000*3600*24)) + 1;
        const gridBack = document.createElement('div');
        gridBack.className = 'timeline-grid-back';
        gridBack.style.gridTemplateColumns = `repeat(${totalDaysCount}, 1fr)`;
        if (startDayIndex >=1 && startDayIndex <= totalDaysCount) {
            const bar = document.createElement('div');
            bar.className = `timeline-bar pb-priority-${task.priority}`;
            bar.style.gridColumnStart = startDayIndex;
            bar.style.gridColumnEnd = `span ${task.duration}`;
            bar.innerText = `${task.duration} дн.`;
            bar.title = task.title;
            const canOpen = task.owner === DB.currentUser || (task.assignedtoarray && task.assignedtoarray.includes(DB.currentUser));
            bar.addEventListener('click', () => {
                if (canOpen) openFullEditModal(task.id);
                else showToast('У вас нет доступа к этой задаче', 'warning');
            });
            gridBack.appendChild(bar);
        }
        const typeIcon = task.scope === 'personal' ? '🔒' : '👥';
        const typeText = task.scope === 'personal' ? 'Личная' : 'Командная';
        const assignees = task.assignedtoarray ? task.assignedtoarray.join(', ') : task.owner;
        
        const infoDiv = document.createElement('div');
        infoDiv.className = 'timeline-task-info';
        infoDiv.innerHTML = `
            <div class="timeline-task-title"><strong>${escapeHtml(task.title)}</strong></div>
            <div class="timeline-badges">
                <span class="timeline-type-badge">${typeIcon} ${typeText}</span>
                <span class="timeline-assignee-badge">👥 ${escapeHtml(assignees)}</span>
            </div>
        `;
        row.appendChild(infoDiv);
        row.appendChild(gridBack);
        rowsContainer.appendChild(row);
    });
}

async function renderFriendsChips() {
    const container = document.getElementById('friends-chips-list');
    if (!container) return;
    container.innerHTML = '';
    if (!DB.currentUser) return;
    const myAccount = await DB.getUser(DB.currentUser);
    const friends = myAccount?.friends || [];
    if (friends.length === 0) {
        container.innerHTML = '<span style="font-size:12px; color:#64748b;">Нет коллег в команде.</span>';
        return;
    }
    friends.forEach(friend => {
        const chip = document.createElement('div');
        chip.className = 'friend-chip';
        chip.innerHTML = `<span>👤 ${escapeHtml(friend)}</span><button class="remove-friend-btn" title="Исключить">×</button>`;
        chip.querySelector('.remove-friend-btn').addEventListener('click', async () => {
            if (confirm(`Исключить ${friend}?`)) {
                await DB.removeFriend(DB.currentUser, friend);
                await DB.addLog('Команда', `${friend} исключён из команды.`);
                scheduleRender();
                showToast(`${friend} исключён из команды`, 'info');
            }
        });
        container.appendChild(chip);
    });
}

function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>]/g, function(m) {
        if (m === '&') return '&amp;';
        if (m === '<') return '&lt;';
        if (m === '>') return '&gt;';
        return m;
    });
}

async function renderKanbanBoard(containerId, tasks) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const lists = {
        todo: container.querySelector('[data-status="todo"] .task-list'),
        progress: container.querySelector('[data-status="progress"] .task-list'),
        done: container.querySelector('[data-status="done"] .task-list')
    };
    Object.values(lists).forEach(l => { if (l) l.innerHTML = ''; });
    if (!Array.isArray(tasks)) tasks = [];
    const sortedTasks = [...tasks].sort((a,b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        const priorityWeight = { high: 3, medium: 2, low: 1 };
        return priorityWeight[b.priority] - priorityWeight[a.priority];
    });
    const counts = { todo:0, progress:0, done:0 };
    sortedTasks.forEach(t => counts[t.status]++);
    Object.keys(lists).forEach(status => {
        const colHeader = container.querySelector(`[data-status="${status}"] h3`);
        if (colHeader) {
            let titleText = status === 'todo' ? 'Нужно сделать' : status === 'progress' ? 'В работе' : 'Готово';
            colHeader.innerHTML = `${titleText} <span class="column-count-badge">${counts[status]}</span>`;
        }
    });
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    for (const task of sortedTasks) {
        const totalSec = await DB.getTotalTimeForTask(task.id);
        const timeStr = formatTime(totalSec);
        
        // Прогресс подзадач
        const { total: subtotal, completed, percent } = await DB.getSubtaskProgress(task.id);
        let subtaskHtml = '';
        if (subtotal > 0) {
            subtaskHtml = `
                <div class="task-subtask-progress" style="font-size: 0.7rem; margin-top: 6px; color: var(--text-muted);">
                    <div>📋 Подзадачи: ${completed}/${subtotal} (${percent}%)</div>
                    <div class="task-subtask-progress-bar"><div class="task-subtask-progress-fill" style="width: ${percent}%;"></div></div>
                </div>
            `;
        }
        
        const card = document.createElement('div');
        card.className = `task-card priority-${task.priority}`;
        card.draggable = true;
        card.id = task.id;
        
        const startDate = new Date(task.startdate);
        startDate.setHours(0, 0, 0, 0);
        const endDate = new Date(startDate);
        endDate.setDate(endDate.getDate() + (task.duration || 1) - 1);
        if (task.status !== 'done' && endDate < today) {
            card.classList.add('overdue');
        }
        
        const dateObj = new Date(task.startdate);
        const formattedDate = dateObj.toLocaleDateString('ru-RU', {day:'numeric', month:'short'});
        const scopeIcon = task.scope === 'personal' ? '🔒' : '👥';
        const scopeText = task.scope === 'personal' ? 'Личная' : 'Командная';
        const assignees = task.assignedtoarray ? task.assignedtoarray.join(', ') : task.owner;
        const pinIcon = task.pinned ? '📌' : '📍';
        
        card.innerHTML = `
            <div class="task-card-header" style="display: flex; justify-content: space-between; align-items: center;">
                <span class="task-tag-badge">🏷️ ${escapeHtml(task.category || 'Общее')}</span>
                <div style="display: flex; gap: 8px; align-items: center;">
                    <button class="pin-btn" title="${task.pinned ? 'Открепить' : 'Закрепить'}">${pinIcon}</button>
                    <span class="task-scope-badge">${scopeIcon} ${scopeText}</span>
                </div>
            </div>
            <h4 title="${escapeHtml(task.title)}">${escapeHtml(task.title)}</h4>
            <p title="${escapeHtml(task.description || 'Нет описания')}">${escapeHtml(task.description || 'Нет описания')}</p>
            <div class="task-meta">
                <span>📅 ${formattedDate}</span>
                <div class="meta-actions">
                    <span class="time-badge">⏳ ${task.duration} дн.</span>
                    ${task.owner === DB.currentUser ? '<button class="delete-btn-meta" title="Удалить">🗑️</button>' : ''}
                </div>
            </div>
            <div class="task-time-badge">⏱️ ${timeStr}</div>
            ${subtaskHtml}
            <div class="task-assignee-badge" title="${escapeHtml(assignees)}">👥 Ответственные: ${escapeHtml(assignees)}</div>
            <div class="task-author-badge" title="${escapeHtml(task.owner)}">✍️ Автор: ${escapeHtml(task.owner)}</div>
        `;
        
        const canOpen = task.owner === DB.currentUser || (task.assignedtoarray && task.assignedtoarray.includes(DB.currentUser));
        
        card.addEventListener('click', (e) => {
            if (e.target.classList.contains('delete-btn-meta') || e.target.classList.contains('time-badge') || e.target.classList.contains('pin-btn')) return;
            if (canOpen) openFullEditModal(task.id);
            else showToast('У вас нет доступа к этой задаче', 'warning');
        });
        const timeBadge = card.querySelector('.time-badge');
        if (timeBadge) {
            timeBadge.addEventListener('click', (e) => {
                e.stopPropagation();
                if (canOpen) openFullEditModal(task.id);
                else showToast('У вас нет доступа к этой задаче', 'warning');
            });
        }
        const delBtn = card.querySelector('.delete-btn-meta');
        if (delBtn) {
            delBtn.addEventListener('click', (e) => { e.stopPropagation(); deleteTask(task.id); });
        }
        const pinBtn = card.querySelector('.pin-btn');
        if (pinBtn) {
            pinBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                await DB.togglePinTask(task.id);
                scheduleRender();
                showToast(task.pinned ? 'Задача откреплена' : 'Задача закреплена', 'info');
            });
        }
        card.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('text/plain', task.id);
            e.dataTransfer.effectAllowed = 'move';
        });
        lists[task.status]?.appendChild(card);
    }
    
    const columns = container.querySelectorAll('.kanban-column');
    columns.forEach(column => {
        const status = column.getAttribute('data-status');
        const taskList = column.querySelector('.task-list');
        if (!taskList) return;
        
        taskList.ondragover = (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
        };
        
        taskList.ondrop = async (e) => {
            e.preventDefault();
            const dragId = e.dataTransfer.getData('text/plain');
            if (!dragId) return;
            const tasksAll = await DB.getCachedTasks();
            const task = tasksAll.find(t => t.id === dragId);
            if (!task) return;
            const canMove = task.owner === DB.currentUser || (task.assignedtoarray && task.assignedtoarray.includes(DB.currentUser));
            if (!canMove) {
                showToast('Перемещать задачу могут только автор и ответственные', 'warning');
                return;
            }
            if (task.status !== status) {
                const success = await DB.updateTaskStatus(dragId, status);
                if (success) {
                    scheduleRender();
                    const settings = await DB.getNotificationSettings();
                    if (settings?.taskMoved === true) {
                        const statusName = status === 'todo' ? 'Нужно сделать' : status === 'progress' ? 'В работе' : 'Готово';
                        showToast(`Задача "${task.title}" перемещена в "${statusName}"`, 'info');
                    }
                } else {
                    showToast('Не удалось переместить задачу', 'error');
                }
            }
        };
    });
}

async function renderPersonalKanban() {
    const personalTasks = await DB.getPersonalTasks();
    if (!Array.isArray(personalTasks)) return;
    const search = document.getElementById('search-input')?.value.toLowerCase() || '';
    const priority = document.getElementById('priority-filter')?.value || 'all';
    const filtered = personalTasks.filter(t => 
        t.title.toLowerCase().includes(search) && 
        (priority === 'all' || t.priority === priority)
    );
    await renderKanbanBoard('kanban-personal-container', filtered);
}

async function renderTeamKanban() {
    const teamTasks = await DB.getTeamTasks();
    if (!Array.isArray(teamTasks)) return;
    const search = document.getElementById('search-input')?.value.toLowerCase() || '';
    const priority = document.getElementById('priority-filter')?.value || 'all';
    const filtered = teamTasks.filter(t => 
        t.title.toLowerCase().includes(search) && 
        (priority === 'all' || t.priority === priority)
    );
    await renderKanbanBoard('kanban-team-container', filtered);
}

async function renderLogs() {
    const container = document.getElementById('logs-container');
    if (!container) return;
    container.innerHTML = '';
    const logs = await DB.getLogs();
    if (!Array.isArray(logs) || logs.length === 0) {
        container.innerHTML = '<div class="log-item" style="text-align:center; color:#64748b;">Нет логов для отображения</div>';
        return;
    }
    logs.forEach(log => {
        if (!log || !log.type || !log.text) return;
        const item = document.createElement('div'); item.className = 'log-item';
        let badgeClass = 'badge-default';
        if (log.type.includes('Создание')) badgeClass = 'badge-create';
        else if (log.type.includes('Перемещение')) badgeClass = 'badge-move';
        else if (log.type.includes('Удаление')) badgeClass = 'badge-delete';
        else if (log.type.includes('Редактирование')) badgeClass = 'badge-edit';
        else if (log.type.includes('Закрепление')) badgeClass = 'badge-pin';
        item.innerHTML = `<span class="log-time">${escapeHtml(log.time)}</span> <span class="log-badge ${badgeClass}">${escapeHtml(log.type)}</span> <span class="log-text">${escapeHtml(log.text)}</span>`;
        container.appendChild(item);
    });
}

async function renderAnalytics() {
    const analyticsPanel = document.getElementById('tab-analytics');
    if (!analyticsPanel || !analyticsPanel.classList.contains('active')) return;

    const tasks = await getTasksForFilter();

    const total = tasks.length;
    const done = tasks.filter(t => t.status === 'done').length;
    const percent = total ? Math.round((done / total) * 100) : 0;
    
    const progressCard = document.querySelector('.analytics-card.progress-card');
    if (progressCard) {
        progressCard.querySelector('.stat-number').innerText = `${percent}%`;
        progressCard.querySelector('.stat-detail').innerHTML = `Выполнено ${done} из ${total} задач`;
    }

    const durations = { todo: [], progress: [], done: [] };
    tasks.forEach(t => {
        if (t.duration) durations[t.status].push(t.duration);
    });
    const avgByStatus = {};
    for (const [status, arr] of Object.entries(durations)) {
        const avg = arr.length ? (arr.reduce((a,b)=>a+b,0)/arr.length).toFixed(1) : 0;
        avgByStatus[status] = avg;
    }

    const avgContainer = document.getElementById('avg-time-by-status');
    if (avgContainer) {
        avgContainer.innerHTML = `
            <ul class="analytics-stats-list">
                <li><span>📋 Нужно сделать</span><span>${avgByStatus.todo || 0} дн.</span></li>
                <li><span>⚙️ В работе</span><span>${avgByStatus.progress || 0} дн.</span></li>
                <li><span>✅ Готово</span><span>${avgByStatus.done || 0} дн.</span></li>
            </ul>
        `;
    }
    
    // Общее затраченное время по отфильтрованным задачам
    let totalSeconds = 0;
    for (const task of tasks) {
        totalSeconds += await DB.getTotalTimeForTask(task.id);
    }
    const totalTimeElem = document.getElementById('total-time-spent');
    if (totalTimeElem) totalTimeElem.innerText = formatTime(totalSeconds);

    const canvas = document.getElementById('completion-chart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
        if (window.completionChart) window.completionChart.destroy();
        const last7Days = [];
        const completedPerDay = [];
        for (let i = 6; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            d.setHours(0, 0, 0, 0);
            const dayLabel = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
            last7Days.push(dayLabel);
            const count = tasks.filter(t => {
                if (t.status !== 'done') return false;
                const start = new Date(t.startdate);
                start.setHours(0, 0, 0, 0);
                return start.getTime() === d.getTime();
            }).length;
            completedPerDay.push(count);
        }
        window.completionChart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: last7Days,
                datasets: [{
                    label: 'Выполнено задач',
                    data: completedPerDay,
                    backgroundColor: '#10b981',
                    borderRadius: 6,
                    barPercentage: 0.7
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: true,
                plugins: {
                    legend: { position: 'top' },
                    tooltip: { callbacks: { label: (ctx) => `${ctx.raw} задач(и)` } }
                },
                scales: {
                    y: { beginAtZero: true, ticks: { stepSize: 1, precision: 0 }, grid: { color: 'var(--border)' } },
                    x: { grid: { display: false } }
                }
            }
        });
    }
}

// ========== ОТЧЁТ ПО ВРЕМЕНИ ==========
async function renderTimeReport() {
    const container = document.getElementById('report-table-container');
    if (!container) return;
    const tasks = await getTasksForFilter();
    const report = [];
    for (const task of tasks) {
        const totalSec = await DB.getTotalTimeForTask(task.id);
        if (totalSec > 0) {
            report.push({
                title: task.title,
                status: task.status,
                totalSeconds: totalSec,
                sessionsCount: 1
            });
        }
    }
    if (!report.length) {
        container.innerHTML = '<div class="admin-placeholder">Нет данных</div>';
        return;
    }
    let html = `<table style="width:100%; border-collapse: collapse; text-align: center;">
        <thead style="border-bottom: 2px solid var(--border);">
            <tr><th>Задача</th><th>Статус</th><th>Затрачено</th><th>Сессий</th></tr>
        </thead><tbody>`;
    report.forEach(item => {
        html += `<tr style="border-bottom: 1px solid var(--border);">
            <td style="padding: 10px;">${escapeHtml(item.title)}</td>
            <td style="padding: 10px;">${item.status}</td>
            <td style="padding: 10px;">${formatTime(item.totalSeconds)}</td>
            <td style="padding: 10px;">${item.sessionsCount}</td>
        </tr>`;
    });
    html += `</tbody></table>`;
    container.innerHTML = html;
}

// ========== АДМИН-ПАНЕЛЬ ==========
async function isCurrentUserAdmin() {
    return await DB.isAdmin();
}

async function isCurrentUserOwner() {
    return await DB.isOwner();
}

async function renderAdminPanel() {
    const container = document.getElementById('admin-users-list');
    if (!container) return;
    
    const isAdmin = await isCurrentUserAdmin();
    if (!isAdmin) {
        container.innerHTML = '<div class="admin-placeholder">Доступ только для администратора</div>';
        return;
    }
    
    const isOwner = await isCurrentUserOwner();
    const users = await DB.getAllUsers();
    if (!users.length) {
        container.innerHTML = '<div class="admin-placeholder">Нет пользователей</div>';
        return;
    }
    
    const emojiOptions = [
        '🧑‍💻', '👨‍🎨', '👩‍🔧', '🐱', '⭐', '🚀', '💪', '🎓', '👑', '🦸', 
        '🐉', '🌸', '🔥', '💎', '⚡', '❤️', '😎', '🎯', '🏆', '🌙'
    ];
    
    const colorOptions = [
        { value: '#6366f1', name: 'Фиолетовый' },
        { value: '#3b82f6', name: 'Синий' },
        { value: '#10b981', name: 'Зелёный' },
        { value: '#f59e0b', name: 'Оранжевый' },
        { value: '#ef4444', name: 'Красный' },
        { value: '#ec489a', name: 'Розовый' }
    ];
    
    container.innerHTML = '';
    for (const user of users) {
        const card = document.createElement('div');
        card.className = 'admin-user-card';
        card.dataset.username = user.username;
        
        const isSelf = (user.username === DB.currentUser);
        
        let roleOptions = '';
        if (isOwner) {
            roleOptions = `
                <option value="user" ${user.role === 'user' ? 'selected' : ''}>Пользователь</option>
                <option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Администратор</option>
                <option value="owner" ${user.role === 'owner' ? 'selected' : ''}>Владелец</option>
            `;
        } else {
            roleOptions = `
                <option value="user" ${user.role === 'user' ? 'selected' : ''} disabled>Пользователь</option>
                <option value="admin" ${user.role === 'admin' ? 'selected' : ''} disabled>Администратор</option>
                <option value="owner" ${user.role === 'owner' ? 'selected' : ''} disabled>Владелец</option>
            `;
        }
        
        let emojiSelectHtml = `<select class="admin-user-avataremoji" ${!isOwner && !isSelf ? 'disabled' : ''}>`;
        for (const emj of emojiOptions) {
            const selected = (user.avataremoji === emj) ? 'selected' : '';
            emojiSelectHtml += `<option value="${emj}" ${selected}>${emj}</option>`;
        }
        emojiSelectHtml += `</select>`;
        
        let colorSelectHtml = `<select class="admin-user-avatarcolor" ${!isOwner && !isSelf ? 'disabled' : ''}>`;
        for (const color of colorOptions) {
            const selected = (user.avatarcolor === color.value) ? 'selected' : '';
            colorSelectHtml += `<option value="${color.value}" ${selected}>${color.name}</option>`;
        }
        colorSelectHtml += `</select>`;
        
        card.innerHTML = `
            <div class="admin-user-header">
                <strong>${escapeHtml(user.username)}</strong>
                ${user.role === 'owner' ? '<span class="admin-badge-small">👑 Владелец</span>' : (user.role === 'admin' ? '<span class="admin-badge-small">👑 Админ</span>' : '')}
            </div>
            <div class="admin-user-details">
                <label>Логин (неизменяем)</label>
                <input type="text" value="${escapeHtml(user.username)}" disabled>
                <label>Пароль (оставьте пустым, чтобы не менять)</label>
                <input type="password" class="admin-user-password" placeholder="Новый пароль" ${!isOwner && !isSelf ? 'disabled' : ''}>
                <label>Bio</label>
                <input type="text" class="admin-user-bio" value="${escapeHtml(user.bio || '')}" ${!isOwner && !isSelf ? 'disabled' : ''}>
                <label>Роль</label>
                <select class="admin-user-role" ${!isOwner ? 'disabled' : ''}>${roleOptions}</select>
                <label>Цвет аватарки</label>
                ${colorSelectHtml}
                <label>Эмодзи аватара</label>
                ${emojiSelectHtml}
            </div>
            <div class="admin-user-actions">
                <button class="save-user-btn" data-username="${escapeHtml(user.username)}" ${!isOwner && !isSelf ? 'disabled' : ''}>💾 Сохранить</button>
                ${(!isSelf && isOwner) ? `<button class="delete-user-btn" data-username="${escapeHtml(user.username)}">🗑️ Удалить</button>` : ''}
            </div>
        `;
        
        container.appendChild(card);
    }
    
    document.querySelectorAll('.save-user-btn:not([disabled])').forEach(btn => {
        btn.removeEventListener('click', handleAdminSave);
        btn.addEventListener('click', handleAdminSave);
    });
    
    document.querySelectorAll('.delete-user-btn').forEach(btn => {
        btn.removeEventListener('click', handleAdminDelete);
        btn.addEventListener('click', handleAdminDelete);
    });
}

async function handleAdminSave(e) {
    const btn = e.currentTarget;
    const username = btn.dataset.username;
    const card = btn.closest('.admin-user-card');
    const newPassword = card.querySelector('.admin-user-password').value.trim();
    const newBio = card.querySelector('.admin-user-bio').value.trim();
    const newRole = card.querySelector('.admin-user-role').value;
    const newAvatarColor = card.querySelector('.admin-user-avatarcolor').value;
    const newAvatarEmoji = card.querySelector('.admin-user-avataremoji').value;
    
    const updates = {};
    if (newPassword) updates.password = newPassword;
    if (newBio !== undefined) updates.bio = newBio;
    if (newRole) updates.role = newRole;
    if (newAvatarColor) updates.avatarcolor = newAvatarColor;
    if (newAvatarEmoji) updates.avataremoji = newAvatarEmoji;
    
    const success = await DB.updateUserByAdmin(username, updates);
    if (success) {
        showToast(`Пользователь ${username} обновлён`, 'success');
        if (username === DB.currentUser) {
            const user = await DB.getUser(username);
            if (user) {
                document.getElementById('user-profile-bio').innerText = user.bio || 'Разработчик';
                const avatarSpan = document.getElementById('user-avatar-initials');
                avatarSpan.innerText = user.avataremoji || '🧑‍💻';
                avatarSpan.style.backgroundColor = user.avatarcolor || '#6366f1';
            }
        }
        await renderAdminPanel();
        scheduleRender();
    } else {
        showToast('Ошибка обновления. Возможно, недостаточно прав.', 'error');
    }
}

async function handleAdminDelete(e) {
    const btn = e.currentTarget;
    const username = btn.dataset.username;
    if (!confirm(`Удалить пользователя "${username}"? Все его задачи и логи будут удалены без возможности восстановления.`)) return;
    
    const success = await DB.deleteUserByAdmin(username);
    if (success) {
        showToast(`Пользователь ${username} удалён`, 'success');
        await renderAdminPanel();
        scheduleRender();
    } else {
        showToast('Ошибка удаления. Только владелец системы может удалять пользователей.', 'error');
    }
}

// ========== ГЛОБАЛЬНЫЕ ФУНКЦИИ ==========
window.createTask = createTask;
window.addFriend = addFriendHandler;
window.clearAllLogs = clearAllLogs;
window.saveEditTask = async function() {
    const saveBtn = document.getElementById('full-modal-save');
    if (saveBtn) saveBtn.click();
};
window.saveProfile = async function() {
    const saveBtn = document.getElementById('profile-save-btn');
    if (saveBtn) saveBtn.click();
};
window.login = async function() {
    const loginBtn = document.getElementById('login-submit-btn');
    if (loginBtn) loginBtn.click();
};
window.register = async function() {
    const regBtn = document.getElementById('register-submit-btn');
    if (regBtn) regBtn.click();
};
window.logout = async function() {
    const logoutBtn = document.getElementById('logout-submit-btn');
    if (logoutBtn) logoutBtn.click();
};