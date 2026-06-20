// db.js — финальная версия с настройками уведомлений, достижениями и ТАЙМЕРОМ УЧЁТА ВРЕМЕНИ
const SUPABASE_URL = 'https://bbbhusqcvobsmaypbufr.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJiYmh1c3Fjdm9ic21heXBidWZyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA2NjEyMzYsImV4cCI6MjA5NjIzNzIzNn0.9-dJyeIpZ-Tj1rMwdMHyJNqH0SNsBehcc9Sc0AkWvlw';

// Принудительно подставляем apikey в каждый запрос (обход бага supabase-js)
const customFetch = async (url, options = {}) => {
    options.headers = options.headers || {};
    options.headers['apikey'] = SUPABASE_ANON_KEY;
    options.headers['Authorization'] = `Bearer ${SUPABASE_ANON_KEY}`;
    return fetch(url, options);
};

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    fetch: customFetch,
    auth: { persistSession: false },
    db: { schema: 'public' }
});

const setupRealtime = () => {
    try {
        supabaseClient.channel('tasks-realtime')
        .on('postgres_changes',{event:'*',schema:'public',table:'tasks'},() => {
            if (window.DB) {
                window.DB.invalidateTasksCache?.();
                if (typeof scheduleRender === 'function') scheduleRender();
            }
        }).subscribe();
        
        supabaseClient.channel('notifications-realtime')
        .on('postgres_changes',{event:'INSERT',schema:'public',table:'notifications'},(payload) => {
            if (payload.new && payload.new.user_id === window.DB?.currentUser) {
                if (typeof showToast === 'function') {
                    showToast(payload.new.message, 'info');
                }
                if (typeof updateNotificationBadge === 'function') updateNotificationBadge();
                if (typeof renderNotifications === 'function') renderNotifications();
            }
        }).subscribe();
    } catch(e){ console.warn('Realtime error', e); }
};

async function fetchWithRetry(fn, retries = 3, delay = 1000, timeout = 10000) {
    let lastError;
    for (let i = 0; i < retries; i++) {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), timeout);
            const result = await fn(controller);
            clearTimeout(timeoutId);
            return result;
        } catch (error) {
            lastError = error;
            console.warn(`Попытка ${i + 1} не удалась:`, error.message);
            if (i === retries - 1) throw error;
            await new Promise(resolve => setTimeout(resolve, delay * (i + 1)));
        }
    }
    throw lastError;
}

const DB = {
    currentUser: null,
    _userCache: new Map(),
    _tasksCache: null,
    _tasksCachePromise: null,
    _logsCache: null,

    async init() {
        try {
            await fetchWithRetry(async () => {
                const { data, error } = await supabaseClient
                    .from('users')
                    .select('username')
                    .limit(1);
                if (error && error.message.includes('relation "users" does not exist')) {
                    throw new Error('Таблицы не созданы – выполните SQL из инструкции');
                }
                if (error) throw error;
                return data;
            }, 2, 1500);
            console.log('✅ Supabase готов'); setupRealtime();
        } catch (err) {
            console.error('❌ Ошибка инициализации:', err);
            alert('Ошибка подключения к Supabase.\nПроверьте интернет и наличие таблиц.\nЕсли таблиц нет – выполните SQL-скрипт из документации.');
        }
    },

    async getUser(username) {
        if (this._userCache.has(username)) return this._userCache.get(username);
        try {
            const data = await fetchWithRetry(async () => {
                const { data, error } = await supabaseClient
                    .from('users')
                    .select('*')
                    .eq('username', username)
                    .maybeSingle();
                if (error) throw error;
                return data;
            });
            this._userCache.set(username, data);
            return data;
        } catch (err) {
            console.error('getUser error:', err);
            return null;
        }
    },

    async saveUser(username, password) {
        try {
            const existing = await this.getUser(username);
            if (existing) return false;
            
            const { count, error: countError } = await supabaseClient
                .from('users')
                .select('*', { count: 'exact', head: true });
            if (countError) throw countError;
            const isFirstUser = (count === 0);
            
            const newUser = {
                username, password,
                friends: [],
                bio: 'Разработчик',
                avatarcolor: '#6366f1',
                avataremoji: '🧑‍💻',
                accentcolor: '#6366f1',
                theme: 'dark',
                role: isFirstUser ? 'owner' : 'user',
                notification_settings: {
                    newTask: true,
                    deadline: true,
                    comment: true,
                    achievement: true,
                    taskMoved: false,
                    taskEdited: false
                }
            };
            await fetchWithRetry(async () => {
                const { error } = await supabaseClient.from('users').insert(newUser);
                if (error) throw error;
            });
            this._userCache.set(username, newUser);
            return true;
        } catch (err) {
            console.error('saveUser error:', err);
            alert(`Ошибка регистрации: ${err.message}`);
            return false;
        }
    },

    async updateUserProfile(username, updates) {
        try {
            const dbUpdates = {};
            if (updates.bio) dbUpdates.bio = updates.bio;
            if (updates.avatarColor) dbUpdates.avatarcolor = updates.avatarColor;
            if (updates.avatarEmoji) dbUpdates.avataremoji = updates.avatarEmoji;
            if (updates.accentColor) dbUpdates.accentcolor = updates.accentColor;
            if (updates.theme) dbUpdates.theme = updates.theme;
            if (updates.password) dbUpdates.password = updates.password;
            if (updates.notification_settings) dbUpdates.notification_settings = updates.notification_settings;
            await fetchWithRetry(async () => {
                const { error } = await supabaseClient
                    .from('users')
                    .update(dbUpdates)
                    .eq('username', username);
                if (error) throw error;
            });
            this._userCache.delete(username);
            return true;
        } catch (err) {
            console.error(err);
            return false;
        }
    },

    getRandomAvatarColor() {
        const colors = ['#6366f1', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#ec489a'];
        return colors[Math.floor(Math.random() * colors.length)];
    },

    // ========== КЭШИРОВАНИЕ ЗАДАЧ ==========
    async getCachedTasks(forceRefresh = false) {
        if (forceRefresh) this._tasksCache = null;
        if (this._tasksCache) return this._tasksCache;
        if (this._tasksCachePromise) return this._tasksCachePromise;
        
        this._tasksCachePromise = (async () => {
            const tasks = await this.getAllAccessibleTasks();
            this._tasksCache = tasks;
            this._tasksCachePromise = null;
            return tasks;
        })();
        return this._tasksCachePromise;
    },

    invalidateTasksCache() {
        this._tasksCache = null;
        this._tasksCachePromise = null;
    },

    async getAllAccessibleTasks() {
        if (!this.currentUser) return [];
        try {
            const tasks = await fetchWithRetry(async () => {
                const { data, error } = await supabaseClient.from('tasks').select('*');
                if (error) throw error;
                return data || [];
            });
            return tasks.filter(task => {
                const assignedTo = task.assignedtoarray || [];
                return task.owner === this.currentUser || assignedTo.includes(this.currentUser);
            });
        } catch (err) {
            console.error('getAllAccessibleTasks error:', err);
            return [];
        }
    },

    async getPersonalTasks() {
        const allTasks = await this.getCachedTasks();
        return allTasks.filter(t => t.scope === 'personal' &&
            (t.owner === this.currentUser || (t.assignedtoarray && t.assignedtoarray.includes(this.currentUser))));
    },

    async getTeamTasks() {
        const allTasks = await this.getCachedTasks();
        return allTasks.filter(t => t.scope === 'team' &&
            (t.owner === this.currentUser || (t.assignedtoarray && t.assignedtoarray.includes(this.currentUser))));
    },

    async addTask(task) {
        task.owner = this.currentUser;
        if (!task.assignedToArray) task.assignedToArray = [this.currentUser];
        if (!task.status) task.status = 'todo';
        if (!task.scope) task.scope = 'team';
        task.pinned = false;
        task.historyLogs = [];
        const dbTask = {
            id: task.id,
            owner: task.owner,
            title: task.title,
            startdate: task.startDate,
            duration: task.duration,
            priority: task.priority,
            description: task.desc,
            category: task.category,
            status: task.status,
            assignedtoarray: task.assignedToArray,
            scope: task.scope,
            pinned: task.pinned,
            historylogs: task.historyLogs
        };
        await fetchWithRetry(async () => {
            const { error } = await supabaseClient.from('tasks').insert(dbTask);
            if (error) throw error;
        });
        await this.addTaskHistory(task.id, 'Создание задачи', 'Задача создана');
        await this.addLog('Создание задачи', `Создана задача "${task.title}" (${task.scope === 'personal' ? 'личная' : 'командная'})`);
        this.invalidateTasksCache();
        await this.checkAndAwardAchievements('task_created', task.id);
    },

    async updateTask(taskId, updatedData) {
        const tasks = await this.getCachedTasks();
        const task = tasks.find(t => t.id === taskId);
        if (!task) return false;
        if (task.owner !== this.currentUser) return false;
        if (updatedData.scope === 'personal') {
            updatedData.assignedToArray = [task.owner];
        }
        const changes = [];
        for (let key in updatedData) {
            if (key === 'assignedToArray') {
                const old = (task.assignedtoarray || []).join(', ');
                const newVal = updatedData.assignedToArray.join(', ');
                if (old !== newVal) changes.push(`Ответственные: ${old} → ${newVal}`);
            } else if (key === 'status') {
                const statusMap = { todo: 'Нужно сделать', progress: 'В работе', done: 'Готово' };
                const old = statusMap[task.status] || task.status;
                const newVal = statusMap[updatedData.status] || updatedData.status;
                if (old !== newVal) changes.push(`Статус: ${old} → ${newVal}`);
            } else if (key === 'priority') {
                const priorityMap = { low: 'Низкий', medium: 'Средний', high: 'Высокий' };
                const old = priorityMap[task.priority] || task.priority;
                const newVal = priorityMap[updatedData.priority] || updatedData.priority;
                if (old !== newVal) changes.push(`Приоритет: ${old} → ${newVal}`);
            } else if (key === 'startDate' && task.startdate !== updatedData.startDate) {
                changes.push(`Дата начала: ${task.startdate} → ${updatedData.startDate}`);
            } else if (key === 'duration' && task.duration !== updatedData.duration) {
                changes.push(`Длительность: ${task.duration} дн. → ${updatedData.duration} дн.`);
            } else if (key === 'title' && task.title !== updatedData.title) {
                changes.push(`Название: "${task.title}" → "${updatedData.title}"`);
            } else if (key === 'desc' && task.description !== updatedData.desc) {
                changes.push(`Описание: изменено`);
            } else if (key === 'category' && task.category !== updatedData.category) {
                changes.push(`Категория: ${task.category || '—'} → ${updatedData.category}`);
            } else if (key === 'scope' && task.scope !== updatedData.scope) {
                const scopeMap = { personal: 'Только для меня', team: 'Для всей команды' };
                const old = scopeMap[task.scope] || task.scope;
                const newVal = scopeMap[updatedData.scope] || updatedData.scope;
                changes.push(`Видимость: ${old} → ${newVal}`);
            }
        }
        const dbUpdate = {};
        if (updatedData.title) dbUpdate.title = updatedData.title;
        if (updatedData.desc) dbUpdate.description = updatedData.desc;
        if (updatedData.startDate) dbUpdate.startdate = updatedData.startDate;
        if (updatedData.duration) dbUpdate.duration = updatedData.duration;
        if (updatedData.priority) dbUpdate.priority = updatedData.priority;
        if (updatedData.category) dbUpdate.category = updatedData.category;
        if (updatedData.status) dbUpdate.status = updatedData.status;
        if (updatedData.scope) dbUpdate.scope = updatedData.scope;
        if (updatedData.assignedToArray) dbUpdate.assignedtoarray = updatedData.assignedToArray;
        await fetchWithRetry(async () => {
            const { error } = await supabaseClient
                .from('tasks')
                .update(dbUpdate)
                .eq('id', taskId);
            if (error) throw error;
        });
        if (changes.length > 0) {
            await this.addTaskHistory(taskId, 'Редактирование', changes.join('; '));
        }
        await this.addLog('Редактирование задачи', `Обновлена задача "${task.title}"`);
        this.invalidateTasksCache();
        if (updatedData.assignedToArray) {
            await this.checkAndAwardAchievements('task_assigned', taskId);
        }
        return true;
    },

    async addTaskHistory(taskId, action, details) {
        const tasks = await this.getCachedTasks();
        const task = tasks.find(t => t.id === taskId);
        if (!task) return;
        const timeStr = new Date().toLocaleString('ru-RU');
        const history = task.historylogs || [];
        history.unshift({
            time: timeStr,
            user: this.currentUser,
            action: action,
            details: details
        });
        if (history.length > 50) history.pop();
        await fetchWithRetry(async () => {
            const { error } = await supabaseClient
                .from('tasks')
                .update({ historylogs: history })
                .eq('id', taskId);
            if (error) throw error;
        });
        if (this._tasksCache) {
            const cachedTask = this._tasksCache.find(t => t.id === taskId);
            if (cachedTask) cachedTask.historylogs = history;
        }
    },

    async updateTaskStatus(taskId, newStatus) {
        const tasks = await this.getCachedTasks();
        const task = tasks.find(t => t.id === taskId);
        if (!task) return false;
        const canMove = task.owner === this.currentUser || (task.assignedtoarray && task.assignedtoarray.includes(this.currentUser));
        if (!canMove) return false;
        const oldStatus = task.status;
        await fetchWithRetry(async () => {
            const { error } = await supabaseClient
                .from('tasks')
                .update({ status: newStatus })
                .eq('id', taskId);
            if (error) throw error;
        });
        const statusMap = { todo: 'Нужно сделать', progress: 'В работе', done: 'Готово' };
        await this.addTaskHistory(taskId, 'Перемещение', `Статус: ${statusMap[oldStatus]} → ${statusMap[newStatus]}`);
        await this.addLog('Перемещение задачи', `Задача "${task.title}" перемещена в "${statusMap[newStatus]}"`);
        this.invalidateTasksCache();
        if (newStatus === 'done' && oldStatus !== 'done') {
            await this.checkAndAwardAchievements('task_completed', taskId);
        }
        return true;
    },

    async togglePinTask(taskId) {
        const tasks = await this.getCachedTasks();
        const task = tasks.find(t => t.id === taskId);
        if (!task) return false;
        const canPin = task.owner === this.currentUser || (task.assignedtoarray && task.assignedtoarray.includes(this.currentUser));
        if (!canPin) return false;
        const newPinned = !task.pinned;
        await fetchWithRetry(async () => {
            const { error } = await supabaseClient
                .from('tasks')
                .update({ pinned: newPinned })
                .eq('id', taskId);
            if (error) throw error;
        });
        await this.addTaskHistory(taskId, 'Закрепление', newPinned ? 'Задача закреплена' : 'Закрепление снято');
        await this.addLog('Закрепление', `Задача "${task.title}" ${newPinned ? 'закреплена' : 'откреплена'}`);
        this.invalidateTasksCache();
        return true;
    },

    async deleteTask(taskId) {
        const tasks = await this.getCachedTasks();
        const task = tasks.find(t => t.id === taskId);
        if (!task || task.owner !== this.currentUser) return false;
        await this.addLog('Удаление задачи', `Удалена задача "${task.title}"`);
        await fetchWithRetry(async () => {
            const { error } = await supabaseClient.from('tasks').delete().eq('id', taskId);
            if (error) throw error;
        });
        this.invalidateTasksCache();
        return true;
    },

    // ========== ЛОГИ ==========
    async getLogs(forceRefresh = false) {
        if (!this.currentUser) return [];
        if (forceRefresh) this._logsCache = null;
        if (this._logsCache) return this._logsCache;
        try {
            const { data, error } = await supabaseClient
                .from('logs')
                .select('*')
                .eq('userid', this.currentUser)
                .order('id', { ascending: false });
            if (error) throw error;
            this._logsCache = data || [];
            return this._logsCache;
        } catch (err) {
            console.error(err);
            return [];
        }
    },

    async addLog(type, text) {
        try {
            const now = new Date();
            const timeStr = now.toTimeString().split(' ')[0];
            await fetchWithRetry(async () => {
                const { error } = await supabaseClient
                    .from('logs')
                    .insert({ time: timeStr, type, text, userid: this.currentUser });
                if (error) throw error;
            });
            this._logsCache = null;
        } catch (err) {
            console.error(err);
        }
    },

    async clearLogs() {
        if (!this.currentUser) return;
        try {
            await fetchWithRetry(async () => {
                const { error } = await supabaseClient
                    .from('logs')
                    .delete()
                    .eq('userid', this.currentUser);
                if (error) throw error;
            });
            this._logsCache = null;
        } catch (err) {
            console.error(err);
        }
    },

    // ========== НАСТРОЙКИ ==========
    async getSetting(key) {
        try {
            const { data, error } = await supabaseClient
                .from('settings')
                .select('value')
                .eq('key', key)
                .maybeSingle();
            if (error) throw error;
            return data?.value || null;
        } catch (err) {
            console.error(err);
            return null;
        }
    },

    async saveSetting(key, value) {
        try {
            const { error } = await supabaseClient
                .from('settings')
                .upsert({ key, value }, { onConflict: 'key' });
            if (error) throw error;
        } catch (err) {
            console.error(err);
        }
    },

    // ========== КОМАНДА (ДРУЗЬЯ) ==========
    async addFriend(currentUsername, friendUsername) {
        const currentUser = await this.getUser(currentUsername);
        const friendUser = await this.getUser(friendUsername);
        if (!currentUser || !friendUser) return false;
        let currentFriends = currentUser.friends || [];
        let friendFriends = friendUser.friends || [];
        let changed = false;
        if (!currentFriends.includes(friendUsername)) {
            currentFriends.push(friendUsername);
            changed = true;
        }
        if (!friendFriends.includes(currentUsername)) {
            friendFriends.push(currentUsername);
            changed = true;
        }
        if (changed) {
            await fetchWithRetry(async () => {
                const { error } = await supabaseClient
                    .from('users')
                    .update({ friends: currentFriends })
                    .eq('username', currentUsername);
                if (error) throw error;
            });
            await fetchWithRetry(async () => {
                const { error } = await supabaseClient
                    .from('users')
                    .update({ friends: friendFriends })
                    .eq('username', friendUsername);
                if (error) throw error;
            });
            this._userCache.set(currentUsername, { ...currentUser, friends: currentFriends });
            this._userCache.set(friendUsername, { ...friendUser, friends: friendFriends });
            return true;
        }
        return false;
    },

    async removeFriend(currentUsername, friendUsername) {
        const currentUser = await this.getUser(currentUsername);
        const friendUser = await this.getUser(friendUsername);
        if (currentUser) {
            const newFriends = (currentUser.friends || []).filter(f => f !== friendUsername);
            await fetchWithRetry(async () => {
                const { error } = await supabaseClient
                    .from('users')
                    .update({ friends: newFriends })
                    .eq('username', currentUsername);
                if (error) throw error;
            });
            this._userCache.set(currentUsername, { ...currentUser, friends: newFriends });
        }
        if (friendUser) {
            const newFriends = (friendUser.friends || []).filter(f => f !== currentUsername);
            await fetchWithRetry(async () => {
                const { error } = await supabaseClient
                    .from('users')
                    .update({ friends: newFriends })
                    .eq('username', friendUsername);
                if (error) throw error;
            });
            this._userCache.set(friendUsername, { ...friendUser, friends: newFriends });
        }
        return true;
    },

    // ========== АДМИН-ПАНЕЛЬ ==========
    async getAllUsers() {
        if (!this.currentUser) return [];
        const currentUserData = await this.getUser(this.currentUser);
        if (currentUserData?.role !== 'owner' && currentUserData?.role !== 'admin') return [];
        try {
            const { data, error } = await supabaseClient
                .from('users')
                .select('username, password, bio, avatarcolor, avataremoji, theme, role, friends, notification_settings');
            if (error) throw error;
            return data || [];
        } catch (err) {
            console.error('getAllUsers error:', err);
            return [];
        }
    },

    async updateUserByAdmin(username, updates) {
        if (!this.currentUser) return false;
        const currentUserData = await this.getUser(this.currentUser);
        if (currentUserData?.role !== 'owner' && currentUserData?.role !== 'admin') return false;
        if (updates.role && updates.role !== currentUserData.role) {
            if (currentUserData.role !== 'owner') {
                console.warn('Только владелец может менять роль пользователя');
                return false;
            }
        }
        try {
            const { error } = await supabaseClient
                .from('users')
                .update(updates)
                .eq('username', username);
            if (error) throw error;
            this._userCache.delete(username);
            return true;
        } catch (err) {
            console.error('updateUserByAdmin error:', err);
            return false;
        }
    },

    async deleteUserByAdmin(username) {
        if (!this.currentUser) return false;
        const currentUserData = await this.getUser(this.currentUser);
        if (currentUserData?.role !== 'owner') return false;
        if (username === this.currentUser) {
            alert('Нельзя удалить самого себя');
            return false;
        }
        try {
            await fetchWithRetry(async () => {
                const { error } = await supabaseClient
                    .from('tasks')
                    .delete()
                    .eq('owner', username);
                if (error) throw error;
            });
            await fetchWithRetry(async () => {
                const { error } = await supabaseClient
                    .from('logs')
                    .delete()
                    .eq('userid', username);
                if (error) throw error;
            });
            await fetchWithRetry(async () => {
                const { error } = await supabaseClient
                    .from('comments')
                    .delete()
                    .eq('user_id', username);
                if (error) throw error;
            });
            await fetchWithRetry(async () => {
                const { error } = await supabaseClient
                    .from('notifications')
                    .delete()
                    .eq('user_id', username);
                if (error) throw error;
            });
            await fetchWithRetry(async () => {
                const { error } = await supabaseClient
                    .from('user_achievements')
                    .delete()
                    .eq('user_id', username);
                if (error) throw error;
            });
            const allUsers = await this.getAllUsers();
            for (const user of allUsers) {
                if (user.friends && user.friends.includes(username)) {
                    const newFriends = user.friends.filter(f => f !== username);
                    await fetchWithRetry(async () => {
                        const { error } = await supabaseClient
                            .from('users')
                            .update({ friends: newFriends })
                            .eq('username', user.username);
                        if (error) throw error;
                    });
                    this._userCache.delete(user.username);
                }
            }
            await fetchWithRetry(async () => {
                const { error } = await supabaseClient
                    .from('users')
                    .delete()
                    .eq('username', username);
                if (error) throw error;
            });
            this._userCache.delete(username);
            return true;
        } catch (err) {
            console.error('deleteUserByAdmin error:', err);
            return false;
        }
    },

    async isAdmin() {
        if (!this.currentUser) return false;
        const user = await this.getUser(this.currentUser);
        return user?.role === 'admin' || user?.role === 'owner';
    },
    
    async isOwner() {
        if (!this.currentUser) return false;
        const user = await this.getUser(this.currentUser);
        return user?.role === 'owner';
    },

    // ========== КОММЕНТАРИИ ==========
    async getComments(taskId) {
        try {
            const { data, error } = await supabaseClient
                .from('comments')
                .select('*')
                .eq('task_id', taskId)
                .order('created_at', { ascending: true });
            if (error) throw error;
            return data || [];
        } catch (err) {
            console.error('getComments error:', err);
            return [];
        }
    },

    async addComment(taskId, text) {
        if (!this.currentUser || !text || !text.trim()) return false;
        try {
            const { error } = await supabaseClient
                .from('comments')
                .insert({
                    task_id: taskId,
                    user_id: this.currentUser,
                    text: text.trim()
                });
            if (error) throw error;
            await this.addLog('Комментарий', `Пользователь [${this.currentUser}] добавил комментарий к задаче.`);
            const mentionRegex = /@([^@]+?)(?=\s|$)/g;
            let match;
            const mentionedUsers = new Set();
            while ((match = mentionRegex.exec(text)) !== null) {
                let username = match[1].trim();
                if (username !== this.currentUser) {
                    const userExists = await this.getUser(username);
                    if (userExists) mentionedUsers.add(username);
                }
            }
            const task = (await this.getCachedTasks()).find(t => t.id === taskId);
            const taskTitle = task?.title || 'задаче';
            for (const username of mentionedUsers) {
                const message = `📢 ${this.currentUser} упомянул вас в комментарии к задаче "${taskTitle}"`;
                await this.addNotification(username, taskId, message);
            }
            await this.checkAndAwardAchievements('comment_added', taskId);
            return true;
        } catch (err) {
            console.error('addComment error:', err);
            return false;
        }
    },

    // ========== УВЕДОМЛЕНИЯ ==========
    async addNotification(userId, taskId, message) {
        if (!userId || !taskId || !message) return false;
        try {
            const { error } = await supabaseClient
                .from('notifications')
                .insert({ user_id: userId, task_id: taskId, message });
            if (error) throw error;
            return true;
        } catch (err) {
            console.error('addNotification error:', err);
            return false;
        }
    },

    async getNotifications(onlyUnread = true) {
        if (!this.currentUser) return [];
        try {
            let query = supabaseClient
                .from('notifications')
                .select('*')
                .eq('user_id', this.currentUser)
                .order('created_at', { ascending: false });
            if (onlyUnread) query = query.eq('is_read', false);
            const { data, error } = await query;
            if (error) throw error;
            return data || [];
        } catch (err) {
            console.error('getNotifications error:', err);
            return [];
        }
    },

    async markNotificationAsRead(notificationId) {
        try {
            const { error } = await supabaseClient
                .from('notifications')
                .update({ is_read: true })
                .eq('id', notificationId);
            if (error) throw error;
            return true;
        } catch (err) {
            console.error('markNotificationAsRead error:', err);
            return false;
        }
    },

    async markAllNotificationsAsRead() {
        if (!this.currentUser) return false;
        try {
            const { error } = await supabaseClient
                .from('notifications')
                .update({ is_read: true })
                .eq('user_id', this.currentUser);
            if (error) throw error;
            return true;
        } catch (err) {
            console.error('markAllNotificationsAsRead error:', err);
            return false;
        }
    },

    // ========== НАСТРОЙКИ УВЕДОМЛЕНИЙ ==========
    async getNotificationSettings() {
        if (!this.currentUser) return null;
        const user = await this.getUser(this.currentUser);
        if (!user) return null;
        let settings = user.notification_settings;
        const defaults = {
            newTask: true,
            deadline: true,
            comment: true,
            achievement: true,
            taskMoved: false,
            taskEdited: false
        };
        if (!settings || typeof settings !== 'object') {
            settings = { ...defaults };
            await this.updateUserProfile(this.currentUser, { notification_settings: settings });
        } else {
            let needUpdate = false;
            for (const key of Object.keys(defaults)) {
                if (!(key in settings)) {
                    settings[key] = defaults[key];
                    needUpdate = true;
                }
            }
            if (needUpdate) {
                await this.updateUserProfile(this.currentUser, { notification_settings: settings });
            }
        }
        return settings;
    },

    async updateNotificationSettings(settings) {
        if (!this.currentUser) return false;
        return await this.updateUserProfile(this.currentUser, { notification_settings: settings });
    },

    // ========== ДОСТИЖЕНИЯ ==========
    getAllAchievementsDefinitions() {
        return [
            { id: 'task_master', name: 'Мастер задач', description: 'Завершить 100 задач', icon: '🏅', condition: (stats) => stats.completedTasksCount >= 100 },
            { id: 'team_player', name: 'Командный игрок', description: 'Быть ответственным в 20 задачах', icon: '🤝', condition: (stats) => stats.assignedCount >= 20 },
            { id: 'deadliner', name: 'Дедлайнер', description: 'Завершить задачу в последний день', icon: '⏰', condition: (stats) => stats.deadlinerCompleted > 0 },
            { id: 'comment_master', name: 'Мастер комментариев', description: 'Написать 50 комментариев', icon: '💬', condition: (stats) => stats.commentsCount >= 50 },
            { id: 'organizer', name: 'Организатор', description: 'Создать 30 задач', icon: '📋', condition: (stats) => stats.tasksCreatedCount >= 30 },
            { id: 'order_lover', name: 'Любитель порядка', description: 'Закрыть 10 задач без просрочки', icon: '🧹', condition: (stats) => stats.onTimeCompletedCount >= 10 },
            { id: 'early_bird', name: 'Ранний старт', description: 'Создать задачу за 7+ дней до дедлайна', icon: '🚀', condition: (stats) => stats.earlyTaskCreated > 0 },
            { id: 'popular_author', name: 'Популярный автор', description: 'Назначить задачу на 5+ человек', icon: '⭐', condition: (stats) => stats.popularTaskCreated > 0 }
        ];
    },

    async getUserAchievements() {
        if (!this.currentUser) return [];
        try {
            const { data, error } = await supabaseClient
                .from('user_achievements')
                .select('achievement_id, earned_at')
                .eq('user_id', this.currentUser);
            if (error) throw error;
            return (data || []).map(a => ({ id: a.achievement_id, earnedAt: a.earned_at }));
        } catch (err) {
            console.error('getUserAchievements error:', err);
            return [];
        }
    },

    async awardAchievement(achievementId) {
        if (!this.currentUser) return false;
        try {
            const { data: existing, error: checkError } = await supabaseClient
                .from('user_achievements')
                .select('id')
                .eq('user_id', this.currentUser)
                .eq('achievement_id', achievementId)
                .maybeSingle();
            if (checkError) throw checkError;
            if (existing) return false;
            const { error } = await supabaseClient
                .from('user_achievements')
                .insert({ user_id: this.currentUser, achievement_id: achievementId });
            if (error) throw error;
            await this.addLog('Достижение', `Получено достижение: ${achievementId}`);
            const def = this.getAllAchievementsDefinitions().find(d => d.id === achievementId);
            const title = def ? `${def.icon} ${def.name}` : achievementId;
            if (typeof window !== 'undefined' && window._onAchievement) {
                window._onAchievement(title);
            }
            return true;
        } catch (err) {
            console.error('awardAchievement error:', err);
            return false;
        }
    },

    async getUserStats(username) {
        const stats = {
            completedTasksCount: 0,
            assignedCount: 0,
            deadlinerCompleted: 0,
            commentsCount: 0,
            tasksCreatedCount: 0,
            onTimeCompletedCount: 0,
            earlyTaskCreated: 0,
            popularTaskCreated: 0
        };
        try {
            const { data: allUserTasks, error: tasksError } = await supabaseClient
                .from('tasks')
                .select('*')
                .or(`owner.eq.${username},assignedtoarray.cs.{${username}}`);
            if (!tasksError && allUserTasks) {
                const completed = allUserTasks.filter(t => t.status === 'done');
                stats.completedTasksCount = completed.length;
                const assignedTasks = allUserTasks.filter(t => t.assignedtoarray && t.assignedtoarray.includes(username));
                stats.assignedCount = assignedTasks.length;
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                for (const task of completed) {
                    const start = new Date(task.startdate);
                    start.setHours(0, 0, 0, 0);
                    const deadline = new Date(start);
                    deadline.setDate(deadline.getDate() + (task.duration || 1) - 1);
                    const isLastDay = (deadline.getTime() === today.getTime());
                    if (isLastDay) stats.deadlinerCompleted++;
                    if (deadline >= today) stats.onTimeCompletedCount++;
                }
            }
            const { count: commentsCount, error: commentsError } = await supabaseClient
                .from('comments')
                .select('*', { count: 'exact', head: true })
                .eq('user_id', username);
            if (!commentsError) stats.commentsCount = commentsCount || 0;
            const { count: createdCount, error: createdError } = await supabaseClient
                .from('tasks')
                .select('*', { count: 'exact', head: true })
                .eq('owner', username);
            if (!createdError) stats.tasksCreatedCount = createdCount || 0;
            const { data: earlyTasks, error: earlyError } = await supabaseClient
                .from('tasks')
                .select('startdate, duration')
                .eq('owner', username);
            if (!earlyError && earlyTasks) {
                for (const task of earlyTasks) {
                    const start = new Date(task.startdate);
                    const end = new Date(start);
                    end.setDate(end.getDate() + (task.duration || 1) - 1);
                    const diffDays = Math.ceil((end - start) / (1000 * 3600 * 24));
                    if (diffDays >= 7) {
                        stats.earlyTaskCreated = 1;
                        break;
                    }
                }
            }
            const { data: popularTasks, error: popularError } = await supabaseClient
                .from('tasks')
                .select('assignedtoarray')
                .eq('owner', username);
            if (!popularError && popularTasks) {
                for (const task of popularTasks) {
                    if (task.assignedtoarray && task.assignedtoarray.length >= 5) {
                        stats.popularTaskCreated = 1;
                        break;
                    }
                }
            }
            return stats;
        } catch (err) {
            console.error('getUserStats error:', err);
            return stats;
        }
    },

    async checkAndAwardAchievements(context, taskId = null) {
        if (!this.currentUser) return;
        const stats = await this.getUserStats(this.currentUser);
        const definitions = this.getAllAchievementsDefinitions();
        for (const def of definitions) {
            if (def.id === 'deadliner') {
                if (context === 'task_completed' && taskId) {
                    const tasks = await this.getCachedTasks();
                    const task = tasks.find(t => t.id === taskId);
                    if (task && task.status === 'done') {
                        const start = new Date(task.startdate);
                        const deadline = new Date(start);
                        deadline.setDate(deadline.getDate() + (task.duration || 1) - 1);
                        const today = new Date();
                        today.setHours(0, 0, 0, 0);
                        if (deadline.getTime() === today.getTime()) {
                            await this.awardAchievement('deadliner');
                        }
                    }
                }
            } else if (def.id === 'early_bird') {
                if (context === 'task_created' && taskId) {
                    const tasks = await this.getCachedTasks();
                    const task = tasks.find(t => t.id === taskId);
                    if (task) {
                        const start = new Date(task.startdate);
                        const end = new Date(start);
                        end.setDate(end.getDate() + (task.duration || 1) - 1);
                        const diffDays = Math.ceil((end - start) / (1000 * 3600 * 24));
                        if (diffDays >= 7) {
                            await this.awardAchievement('early_bird');
                        }
                    }
                }
            } else if (def.id === 'popular_author') {
                if (context === 'task_created' || context === 'task_assigned') {
                    const tasks = await this.getCachedTasks();
                    const userTasks = tasks.filter(t => t.owner === this.currentUser);
                    let found = false;
                    for (const t of userTasks) {
                        if (t.assignedtoarray && t.assignedtoarray.length >= 5) {
                            found = true;
                            break;
                        }
                    }
                    if (found) await this.awardAchievement('popular_author');
                }
            } else if (def.id === 'order_lover') {
                if (context === 'task_completed') {
                    const statsNow = await this.getUserStats(this.currentUser);
                    if (statsNow.onTimeCompletedCount >= 10) {
                        await this.awardAchievement('order_lover');
                    }
                }
            } else {
                if (def.condition(stats)) {
                    await this.awardAchievement(def.id);
                }
            }
        }
    },

    // ========== ТАЙМЕР УЧЁТА ВРЕМЕНИ ==========
    async startTimeSession(taskId) {
        if (!this.currentUser) return false;
        const active = await this.getActiveSession(taskId);
        if (active) return false;
        try {
            const { error } = await supabaseClient
                .from('time_sessions')
                .insert({
                    task_id: taskId,
                    user_id: this.currentUser,
                    start_time: new Date().toISOString()
                });
            if (error) throw error;
            await this.addLog('Таймер', `Запущен таймер для задачи ${taskId}`);
            return true;
        } catch (err) {
            console.error('startTimeSession error:', err);
            return false;
        }
    },

    async stopTimeSession(taskId) {
        if (!this.currentUser) return false;
        try {
            const { data, error: fetchError } = await supabaseClient
                .from('time_sessions')
                .select('id')
                .eq('task_id', taskId)
                .eq('user_id', this.currentUser)
                .is('end_time', null)
                .maybeSingle();
            if (fetchError) throw fetchError;
            if (!data) return false;
            const { error } = await supabaseClient
                .from('time_sessions')
                .update({ end_time: new Date().toISOString() })
                .eq('id', data.id);
            if (error) throw error;
            await this.addLog('Таймер', `Остановлен таймер для задачи ${taskId}`);
            return true;
        } catch (err) {
            console.error('stopTimeSession error:', err);
            return false;
        }
    },

    async getActiveSession(taskId) {
        if (!this.currentUser) return null;
        try {
            const { data, error } = await supabaseClient
                .from('time_sessions')
                .select('*')
                .eq('task_id', taskId)
                .eq('user_id', this.currentUser)
                .is('end_time', null)
                .maybeSingle();
            if (error) throw error;
            return data;
        } catch (err) {
            console.error('getActiveSession error:', err);
            return null;
        }
    },

    async getTotalTimeForTask(taskId) {
        if (!this.currentUser) return 0;
        try {
            const { data, error } = await supabaseClient
                .from('time_sessions')
                .select('duration_seconds')
                .eq('task_id', taskId)
                .eq('user_id', this.currentUser);
            if (error) throw error;
            const total = data.reduce((sum, s) => sum + (s.duration_seconds || 0), 0);
            return total;
        } catch (err) {
            console.error('getTotalTimeForTask error:', err);
            return 0;
        }
    },

    async getTotalTimeForTaskAll(taskId) {
        if (!this.currentUser) return 0;
        const task = (await this.getCachedTasks()).find(t => t.id === taskId);
        if (!task || task.owner !== this.currentUser) return 0;
        try {
            const { data, error } = await supabaseClient
                .from('time_sessions')
                .select('duration_seconds')
                .eq('task_id', taskId);
            if (error) throw error;
            const total = data.reduce((sum, s) => sum + (s.duration_seconds || 0), 0);
            return total;
        } catch (err) {
            console.error('getTotalTimeForTaskAll error:', err);
            return 0;
        }
    },

    async addManualTime(taskId, seconds, description = 'Ручной ввод') {
        if (!this.currentUser) return false;
        const task = (await this.getCachedTasks()).find(t => t.id === taskId);
        if (!task || (task.owner !== this.currentUser && !(task.assignedtoarray || []).includes(this.currentUser))) {
            console.warn('Нет прав для добавления времени');
            return false;
        }
        try {
            const start = new Date();
            const end = new Date(start.getTime() + seconds * 1000);
            const { error } = await supabaseClient
                .from('time_sessions')
                .insert({
                    task_id: taskId,
                    user_id: this.currentUser,
                    start_time: start.toISOString(),
                    end_time: end.toISOString()
                });
            if (error) throw error;
            await this.addLog('Таймер', `Добавлено ${seconds} сек. к задаче "${task.title}"`);
            return true;
        } catch (err) {
            console.error('addManualTime error:', err);
            return false;
        }
    },
    // ========== ПОДЗАДАЧИ ==========

// Получить все подзадачи для задачи
async getSubtasks(taskId) {
    try {
        const { data, error } = await supabaseClient
            .from('subtasks')
            .select('*')
            .eq('task_id', taskId)
            .order('order_index', { ascending: true });
        if (error) throw error;
        return data || [];
    } catch (err) {
        console.error('getSubtasks error:', err);
        return [];
    }
},

// Добавить подзадачу
async addSubtask(taskId, title) {
    if (!title.trim()) return false;
    try {
        // Получаем текущий максимальный order_index
        const existing = await this.getSubtasks(taskId);
        const maxOrder = existing.reduce((max, s) => Math.max(max, s.order_index || 0), 0);
        const { error } = await supabaseClient
            .from('subtasks')
            .insert({
                task_id: taskId,
                title: title.trim(),
                order_index: maxOrder + 1
            });
        if (error) throw error;
        await this.addLog('Подзадача', `Добавлена подзадача "${title}" к задаче ${taskId}`);
        return true;
    } catch (err) {
        console.error('addSubtask error:', err);
        return false;
    }
},

// Обновить статус подзадачи
async toggleSubtask(subtaskId, completed) {
    try {
        const { error } = await supabaseClient
            .from('subtasks')
            .update({ completed: completed })
            .eq('id', subtaskId);
        if (error) throw error;
        await this.addLog('Подзадача', `Подзадача ${subtaskId} ${completed ? 'завершена' : 'возобновлена'}`);
        return true;
    } catch (err) {
        console.error('toggleSubtask error:', err);
        return false;
    }
},

// Удалить подзадачу
async deleteSubtask(subtaskId) {
    try {
        const { error } = await supabaseClient
            .from('subtasks')
            .delete()
            .eq('id', subtaskId);
        if (error) throw error;
        await this.addLog('Подзадача', `Удалена подзадача ${subtaskId}`);
        return true;
    } catch (err) {
        console.error('deleteSubtask error:', err);
        return false;
    }
},

// Обновить название подзадачи
async updateSubtaskTitle(subtaskId, title) {
    if (!title.trim()) return false;
    try {
        const { error } = await supabaseClient
            .from('subtasks')
            .update({ title: title.trim() })
            .eq('id', subtaskId);
        if (error) throw error;
        return true;
    } catch (err) {
        console.error('updateSubtaskTitle error:', err);
        return false;
    }
},

// Получить прогресс подзадач для задачи (возвращает { total, completed, percent })
async getSubtaskProgress(taskId) {
    const subtasks = await this.getSubtasks(taskId);
    const total = subtasks.length;
    const completed = subtasks.filter(s => s.completed).length;
    return { total, completed, percent: total ? Math.round((completed / total) * 100) : 0 };
},

    async getUserTimeReport(userId = null, fromDate = null, toDate = null) {
        const targetUser = userId || this.currentUser;
        if (!targetUser) return [];
        try {
            let query = supabaseClient
                .from('time_sessions')
                .select(`
                    task_id,
                    duration_seconds,
                    start_time,
                    tasks (title, status, owner)
                `)
                .eq('user_id', targetUser);
            if (fromDate) query = query.gte('start_time', fromDate);
            if (toDate) query = query.lte('start_time', toDate);
            const { data, error } = await query;
            if (error) throw error;
            const report = {};
            data.forEach(s => {
                const taskId = s.task_id;
                if (!report[taskId]) {
                    report[taskId] = {
                        title: s.tasks?.title || 'Неизвестно',
                        status: s.tasks?.status || 'unknown',
                        totalSeconds: 0,
                        sessions: []
                    };
                }
                report[taskId].totalSeconds += s.duration_seconds || 0;
                report[taskId].sessions.push(s);
            });
            return Object.values(report).sort((a,b) => b.totalSeconds - a.totalSeconds);
        } catch (err) {
            console.error('getUserTimeReport error:', err);
            return [];
        }
    }
};

window.DB = DB;