/** Strings of the user-management screen. Error texts of `@/core/auth` refusals live in `lib.ts`. */
import { defineMessages } from '@/core/i18n';

export const m = defineMessages({
  /* ---------------------------------- page ---------------------------------- */
  title: { en: 'Users', ar: 'المستخدمون' },
  subtitle: {
    en: 'Every employee account of the group in one place: who can sign in, to which department and with which role.',
    ar: 'جميع حسابات موظفي المجموعة في مكان واحد: من يسجّل الدخول، وإلى أي قسم، وبأي دور.',
  },
  addUser: { en: 'Add user', ar: 'إضافة مستخدم' },
  views: { en: 'User management views', ar: 'طرق عرض إدارة المستخدمين' },
  tabDirectory: { en: 'Users', ar: 'المستخدمون' },
  tabRoles: { en: 'Roles and access', ar: 'الأدوار والصلاحيات' },

  /* --------------------------------- counts --------------------------------- */
  allUsers: { en: 'All users', ar: 'جميع المستخدمين' },
  activeOf: { en: '{active} active', ar: '{active} نشط' },
  activeInactive: { en: '{active} active, {inactive} inactive', ar: '{active} نشط، {inactive} غير نشط' },

  /* ---------------------------------- table --------------------------------- */
  tableCaption: { en: 'Users of the group', ar: 'مستخدمو المجموعة' },
  searchUsers: { en: 'Search name, ID, email or role', ar: 'ابحث بالاسم أو الرقم أو البريد أو الدور' },
  employeeId: { en: 'Employee ID', ar: 'الرقم الوظيفي' },
  department: { en: 'Department', ar: 'القسم' },
  roleAndDepartment: { en: 'Role and department', ar: 'الدور والقسم' },
  idAndEmail: { en: 'Employee ID and email', ar: 'الرقم الوظيفي والبريد' },
  statusAndPin: { en: 'Status and PIN', ar: 'الحالة ورمز PIN' },
  createdOn: { en: 'Created', ar: 'أُنشئ في' },
  fastPin: { en: 'Fast PIN', ar: 'رمز PIN السريع' },
  pinSet: { en: 'PIN set', ar: 'رمز PIN مفعّل' },
  pinNotSet: { en: 'No PIN', ar: 'بلا رمز PIN' },
  lastSignIn: { en: 'Last sign-in', ar: 'آخر دخول' },
  neverSignedIn: { en: 'Never', ar: 'لم يسجّل الدخول' },
  you: { en: 'You', ar: 'أنت' },
  allDepartments: { en: 'All departments', ar: 'كل الأقسام' },
  allRoles: { en: 'All roles', ar: 'كل الأدوار' },
  allStatuses: { en: 'All statuses', ar: 'كل الحالات' },
  filterDepartment: { en: 'Filter by department', ar: 'تصفية حسب القسم' },
  filterRole: { en: 'Filter by role', ar: 'تصفية حسب الدور' },
  filterStatus: { en: 'Filter by status', ar: 'تصفية حسب الحالة' },
  clearFilters: { en: 'Clear filters', ar: 'مسح عوامل التصفية' },
  noMatchTitle: { en: 'No users match these filters', ar: 'لا يوجد مستخدمون مطابقون لعوامل التصفية' },
  noMatchBody: { en: 'Change the filters or clear them to see every user.', ar: 'غيّر عوامل التصفية أو امسحها لعرض جميع المستخدمين.' },
  userActions: { en: 'Actions for {name}', ar: 'إجراءات {name}' },
  csvNameAr: { en: 'Name (Arabic)', ar: 'الاسم (عربي)' },
  csvNameEn: { en: 'Name (English)', ar: 'الاسم (إنجليزي)' },

  /* --------------------------------- actions -------------------------------- */
  openFile: { en: 'Open file', ar: 'فتح الملف' },
  editUser: { en: 'Edit details', ar: 'تعديل البيانات' },
  resetPassword: { en: 'Reset password', ar: 'إعادة تعيين كلمة المرور' },
  setPin: { en: 'Set PIN', ar: 'تعيين رمز PIN' },
  changePin: { en: 'Change PIN', ar: 'تغيير رمز PIN' },
  clearPin: { en: 'Clear PIN', ar: 'إزالة رمز PIN' },
  deactivate: { en: 'Deactivate', ar: 'تعطيل الحساب' },
  activate: { en: 'Activate', ar: 'تفعيل الحساب' },
  viewActivity: { en: 'View activity in the audit log', ar: 'عرض النشاط في سجل التدقيق' },
  hintOwnAccount: { en: 'Your account', ar: 'حسابك' },
  hintLastAdmin: { en: 'Only Super-Admin', ar: 'المدير العام الوحيد' },

  /* ------------------------------ activate/deactivate ----------------------- */
  deactivateTitle: { en: 'Deactivate {name}?', ar: 'تعطيل حساب {name}؟' },
  deactivateBody: {
    en: '{id} will no longer be able to sign in with a password or PIN, and their approval PIN stops working. Their records and audit history are kept. You can activate the account again at any time.',
    ar: 'لن يتمكّن صاحب الرقم {id} من تسجيل الدخول بكلمة المرور أو رمز PIN، ويتوقف رمز الاعتماد الخاص به. تبقى سجلاته وتاريخه في سجل التدقيق محفوظة، ويمكنك تفعيل الحساب مجدداً في أي وقت.',
  },
  activateTitle: { en: 'Activate {name}?', ar: 'تفعيل حساب {name}؟' },
  activateBody: {
    en: '{id} will be able to sign in to {department} again with their existing password.',
    ar: 'سيتمكّن صاحب الرقم {id} من تسجيل الدخول إلى {department} مجدداً بكلمة المرور الحالية.',
  },
  userDeactivated: { en: '{name} deactivated', ar: 'تم تعطيل حساب {name}' },
  userActivated: { en: '{name} activated', ar: 'تم تفعيل حساب {name}' },
  protectedSelf: {
    en: 'This is the account you are signed in with. It cannot be deactivated or moved to another role from here; another Super-Admin has to do that.',
    ar: 'هذا هو الحساب الذي سجّلت به الدخول. لا يمكن تعطيله أو نقله إلى دور آخر من هنا، ويلزم أن يقوم بذلك مدير عام آخر.',
  },
  protectedSelfOnly: {
    en: 'This is the account you are signed in with, and the only active Super-Admin of the group. It cannot be deactivated or moved to another role, so the group never loses its administrator.',
    ar: 'هذا هو الحساب الذي سجّلت به الدخول، وهو حساب المدير العام النشط الوحيد في المجموعة. لا يمكن تعطيله أو نقله إلى دور آخر حتى لا تبقى المجموعة بلا مدير.',
  },
  protectedLastAdmin: {
    en: 'This is the only active Super-Admin account. Give another user the Super-Admin role before deactivating it or changing its role.',
    ar: 'هذا هو حساب المدير العام النشط الوحيد. امنح مستخدماً آخر دور المدير العام قبل تعطيله أو تغيير دوره.',
  },
  protectedTitle: { en: 'Protected account', ar: 'حساب محمي' },

  /* ------------------------------- add / edit form -------------------------- */
  addTitle: { en: 'Add user', ar: 'إضافة مستخدم' },
  addDescription: {
    en: 'The account is active as soon as it is added. Hand the sign-in details to the employee yourself.',
    ar: 'يصبح الحساب نشطاً فور إضافته. سلّم بيانات الدخول للموظف بنفسك.',
  },
  editTitle: { en: 'Edit {name}', ar: 'تعديل بيانات {name}' },
  fullName: { en: 'Full name', ar: 'الاسم الكامل' },
  employeeIdHint: { en: 'Used to sign in. It cannot be changed later.', ar: 'يُستخدم لتسجيل الدخول ولا يمكن تغييره لاحقاً.' },
  employeeIdFixed: { en: 'The Employee ID cannot be changed.', ar: 'لا يمكن تغيير الرقم الوظيفي.' },
  emailHint: { en: 'The employee can also sign in with this address.', ar: 'يمكن للموظف تسجيل الدخول بهذا العنوان أيضاً.' },
  rolePlaceholder: { en: 'Choose a role', ar: 'اختر الدور الوظيفي' },
  roleHint: { en: 'The department follows the role.', ar: 'يتحدّد القسم تلقائياً حسب الدور.' },
  signsInTo: { en: 'Signs in to', ar: 'يسجّل الدخول إلى' },
  phoneOptional: { en: 'Phone (optional)', ar: 'الهاتف (اختياري)' },
  initialPassword: { en: 'Initial password', ar: 'كلمة المرور الأولية' },
  passwordHint: { en: 'At least {n} characters.', ar: '{n} أحرف على الأقل.' },
  passwordHintStrong: { en: 'At least {n} characters, with a letter and a digit.', ar: '{n} أحرف على الأقل، منها حرف ورقم.' },
  generate: { en: 'Generate', ar: 'توليد' },
  showPassword: { en: 'Show password', ar: 'إظهار كلمة المرور' },
  hidePassword: { en: 'Hide password', ar: 'إخفاء كلمة المرور' },
  pinOptional: { en: '4-digit PIN (optional)', ar: 'رمز PIN من 4 أرقام (اختياري)' },
  pinHintSignin: { en: 'For fast sign-in on the restaurant PIN pad.', ar: 'للدخول السريع من لوحة PIN في المطعم.' },
  pinHintApproval: { en: 'For approving overrides, voids and discounts.', ar: 'لاعتماد التجاوزات والإلغاءات والخصومات.' },
  pinHintBoth: {
    en: 'For fast sign-in on the restaurant PIN pad and for approving discounts, voids and refunds.',
    ar: 'للدخول السريع من لوحة PIN في المطعم ولاعتماد الخصومات والإلغاءات والمبالغ المستردة.',
  },
  roleLockedSelf: { en: 'You cannot change your own role.', ar: 'لا يمكنك تغيير دورك الوظيفي.' },
  roleLockedLastAdmin: { en: 'The only active Super-Admin has to keep this role.', ar: 'يجب أن يحتفظ المدير العام النشط الوحيد بهذا الدور.' },
  roleChangeNote: {
    en: 'Changing the role moves {name} from {from} to {to}. From the next sign-in they will only be able to open {to}.',
    ar: 'تغيير الدور ينقل {name} من {from} إلى {to}، ومن الدخول التالي لن يفتح إلا {to}.',
  },
  userAdded: { en: 'User added', ar: 'تمت إضافة المستخدم' },
  userAddedDetail: { en: '{name} can now sign in to {department}.', ar: 'يستطيع {name} الآن تسجيل الدخول إلى {department}.' },
  userAddedToast: { en: 'User {id} added', ar: 'تمت إضافة المستخدم {id}' },
  userUpdated: { en: 'User updated', ar: 'تم تحديث بيانات المستخدم' },
  noChanges: { en: 'Nothing has been changed yet.', ar: 'لم يتغيّر شيء بعد.' },

  /* ------------------------------ credentials card -------------------------- */
  handoverTitle: { en: 'Sign-in details to hand over', ar: 'بيانات الدخول للتسليم' },
  handoverBody: {
    en: 'The password is shown only now. It is stored hashed and cannot be read back later.',
    ar: 'تظهر كلمة المرور الآن فقط؛ فهي تُحفظ مشفّرة ولا يمكن قراءتها لاحقاً.',
  },
  password: { en: 'Password', ar: 'كلمة المرور' },
  pin: { en: 'PIN', ar: 'رمز PIN' },
  signInAt: { en: 'Signs in at', ar: 'صفحة الدخول' },
  copyDetails: { en: 'Copy details', ar: 'نسخ البيانات' },
  copyPassword: { en: 'Copy password', ar: 'نسخ كلمة المرور' },
  addAnother: { en: 'Add another user', ar: 'إضافة مستخدم آخر' },

  /* ------------------------------ reset password ---------------------------- */
  resetTitle: { en: 'Reset password for {name}', ar: 'إعادة تعيين كلمة المرور للمستخدم {name}' },
  resetDescription: {
    en: 'The current password stops working immediately. Hand the new one to the employee yourself.',
    ar: 'تتوقف كلمة المرور الحالية عن العمل فوراً. سلّم الكلمة الجديدة للموظف بنفسك.',
  },
  newPassword: { en: 'New password', ar: 'كلمة المرور الجديدة' },
  passwordReset: { en: 'Password reset for {name}', ar: 'تمت إعادة تعيين كلمة المرور للمستخدم {name}' },
  passwordResetDone: { en: 'New password set', ar: 'تم تعيين كلمة المرور الجديدة' },

  /* ----------------------------------- PIN ---------------------------------- */
  pinTitleSet: { en: 'Set PIN for {name}', ar: 'تعيين رمز PIN للمستخدم {name}' },
  pinTitleChange: { en: 'Change PIN of {name}', ar: 'تغيير رمز PIN للمستخدم {name}' },
  pinDescriptionSignin: {
    en: 'A 4-digit PIN lets this employee sign in quickly on the restaurant PIN pad.',
    ar: 'رمز من 4 أرقام يتيح لهذا الموظف الدخول السريع من لوحة PIN في المطعم.',
  },
  pinDescriptionApproval: {
    en: 'A 4-digit PIN lets this manager approve overrides, voids and discounts at any screen of the department.',
    ar: 'رمز من 4 أرقام يتيح لهذا المدير اعتماد التجاوزات والإلغاءات والخصومات من أي شاشة في القسم.',
  },
  pinDescriptionBoth: {
    en: 'A 4-digit PIN lets this manager sign in quickly on the restaurant PIN pad and approve discounts, voids and refunds at any till.',
    ar: 'رمز من 4 أرقام يتيح لهذا المدير الدخول السريع من لوحة PIN في المطعم واعتماد الخصومات والإلغاءات والمبالغ المستردة من أي صندوق.',
  },
  pinDescriptionNone: {
    en: 'This role does not use a PIN today. One can still be set; it only works where the department offers PIN sign-in.',
    ar: 'هذا الدور لا يستخدم رمز PIN حالياً. يمكن تعيين رمز، لكنه يعمل فقط حيث يتيح القسم الدخول بالرمز.',
  },
  newPin: { en: 'New 4-digit PIN', ar: 'رمز PIN الجديد (4 أرقام)' },
  pinDigitsHint: { en: 'Digits only. Each employee needs a different PIN.', ar: 'أرقام فقط. لكل موظف رمز مختلف.' },
  showPin: { en: 'Show PIN', ar: 'إظهار الرمز' },
  hidePin: { en: 'Hide PIN', ar: 'إخفاء الرمز' },
  savePin: { en: 'Save PIN', ar: 'حفظ الرمز' },
  pinSaved: { en: 'PIN set for {name}', ar: 'تم تعيين رمز PIN للمستخدم {name}' },
  pinCurrentlySet: { en: 'A PIN is set for this user.', ar: 'لهذا المستخدم رمز PIN مفعّل.' },
  pinCurrentlyNone: { en: 'No PIN is set for this user.', ar: 'لا يوجد رمز PIN لهذا المستخدم.' },
  clearPinTitle: { en: 'Clear the PIN of {name}?', ar: 'إزالة رمز PIN للمستخدم {name}؟' },
  clearPinBodySignin: {
    en: 'They will have to sign in with their Employee ID and password until a new PIN is set.',
    ar: 'سيسجّل الدخول بالرقم الوظيفي وكلمة المرور إلى أن يُعيَّن رمز جديد.',
  },
  clearPinBodyApproval: {
    en: 'They will not be able to approve overrides, voids or discounts by PIN until a new one is set.',
    ar: 'لن يتمكّن من اعتماد التجاوزات أو الإلغاءات أو الخصومات بالرمز إلى أن يُعيَّن رمز جديد.',
  },
  pinCleared: { en: 'PIN cleared for {name}', ar: 'تمت إزالة رمز PIN للمستخدم {name}' },

  /* ------------------------------- user drawer ------------------------------ */
  fileTitle: { en: 'User file', ar: 'ملف المستخدم' },
  accountStatus: { en: 'Account status', ar: 'حالة الحساب' },
  statusActiveLine: { en: 'Active: this account can sign in.', ar: 'نشط: يستطيع هذا الحساب تسجيل الدخول.' },
  statusInactiveLine: { en: 'Inactive: this account cannot sign in.', ar: 'غير نشط: لا يستطيع هذا الحساب تسجيل الدخول.' },
  deactivateHint: {
    en: 'Deactivating blocks sign-in and the approval PIN; records and history are kept.',
    ar: 'التعطيل يوقف تسجيل الدخول ورمز الاعتماد، وتبقى السجلات والتاريخ محفوظة.',
  },
  activateHint: { en: 'Activating lets the employee sign in again with the existing password.', ar: 'التفعيل يتيح للموظف تسجيل الدخول مجدداً بكلمة المرور الحالية.' },
  profile: { en: 'Profile', ar: 'البيانات الأساسية' },
  access: { en: 'Access', ar: 'الصلاحيات' },
  canSignInTo: { en: 'Can sign in to', ar: 'يستطيع تسجيل الدخول إلى' },
  cannotSignIn: { en: 'Cannot sign in while the account is inactive.', ar: 'لا يمكنه تسجيل الدخول ما دام الحساب غير نشط.' },
  signInMethods: { en: 'Sign-in methods', ar: 'طرق الدخول' },
  methodPassword: { en: 'Employee ID or email with password', ar: 'الرقم الوظيفي أو البريد مع كلمة المرور' },
  methodPin: { en: 'Fast PIN on the restaurant PIN pad', ar: 'رمز PIN السريع من لوحة المطعم' },
  approvalAuthority: { en: 'Approval authority', ar: 'صلاحية الاعتماد' },
  approvalYesPin: { en: 'Yes, by role and by approval PIN', ar: 'نعم، بحكم الدور وبرمز الاعتماد' },
  approvalYesNoPin: {
    en: 'Yes, by role. No approval PIN is set, so they cannot approve at another user’s screen.',
    ar: 'نعم، بحكم الدور. لا يوجد رمز اعتماد، فلا يمكنه الاعتماد من شاشة مستخدم آخر.',
  },
  approvalNo: { en: 'No', ar: 'لا' },
  areasOfWork: { en: 'What this role can do', ar: 'ما يتيحه هذا الدور' },
  seeMatrix: { en: 'Compare all roles', ar: 'مقارنة جميع الأدوار' },
  recentActivity: { en: 'Recent activity', ar: 'النشاط الأخير' },
  recentActivityEmpty: { en: 'No activity recorded for this user yet.', ar: 'لا يوجد نشاط مسجّل لهذا المستخدم بعد.' },
  accountHistory: { en: 'Changes to this account', ar: 'تغييرات على هذا الحساب' },
  activityCount: { en: '{entries} in the audit log', ar: '{entries} في سجل التدقيق' },
  viewAllActivity: { en: 'View all activity', ar: 'عرض كل النشاط' },
  userNotFoundTitle: { en: 'User not found', ar: 'المستخدم غير موجود' },
  userNotFoundBody: { en: 'No user has the Employee ID {id}.', ar: 'لا يوجد مستخدم بالرقم الوظيفي {id}.' },
  headOffice: { en: 'Head office', ar: 'المقر الرئيسي' },

  /* ------------------------------ roles & access ---------------------------- */
  matrixIntro: {
    en: 'What each role may do, read from the permission lists the departments enforce on every action. The Group Owner passes every check in every department.',
    ar: 'ما يتيحه كل دور، مقروءاً من قوائم الصلاحيات التي تطبّقها الأقسام على كل إجراء. مالك المجموعة يتجاوز جميع الفحوص في جميع الأقسام.',
  },
  areaOfWork: { en: 'Area of work', ar: 'مجال العمل' },
  allowed: { en: 'Allowed', ar: 'مسموح' },
  notAllowed: { en: 'Not allowed', ar: 'غير مسموح' },
  approver: { en: 'Approver', ar: 'صاحب اعتماد' },
  showUsersOfRole: { en: 'Show users with the role {role}', ar: 'عرض المستخدمين بدور {role}' },
  matrixCaption: { en: 'Access of each role in {department}', ar: 'صلاحيات كل دور في {department}' },
  pinSignInNote: {
    en: 'Staff of this department can also sign in with a 4-digit PIN on the restaurant PIN pad.',
    ar: 'يستطيع موظفو هذا القسم الدخول أيضاً برمز PIN من 4 أرقام من لوحة المطعم.',
  },
  groupOnlyNote: {
    en: 'Department staff can never open the Group Executive Portal.',
    ar: 'لا يستطيع موظفو الأقسام فتح بوابة الإدارة التنفيذية للمجموعة إطلاقاً.',
  },
});
