const sequelize = require('../util/database');
const User = require('../models/user');

const HELP_TEXT = [
    'Usage: node scripts/promote-user-to-admin.js --email=user@example.com',
    '   or: npm run admin:promote -- --email=user@example.com',
    '',
    'Options:',
    '  --email   Email address of the existing user to promote',
    '  --help    Show this help message'
].join('\n');

const normalizeEmail = value => value ? value.trim().toLowerCase() : '';

const getEmailArgument = () => {
    const args = process.argv.slice(2);

    if (args.includes('--help') || args.includes('-h')) {
        console.log(HELP_TEXT);
        process.exit(0);
    }

    const directEmail = args.find(argument => !argument.startsWith('--'));
    if (directEmail) {
        return normalizeEmail(directEmail);
    }

    const emailOption = args.find(argument => argument.startsWith('--email='));
    if (emailOption) {
        return normalizeEmail(emailOption.slice('--email='.length));
    }

    const emailIndex = args.indexOf('--email');
    if (emailIndex >= 0) {
        return normalizeEmail(args[emailIndex + 1]);
    }

    return '';
};

const email = getEmailArgument();

if (!email) {
    console.error('Missing user email.');
    console.error(HELP_TEXT);
    process.exit(1);
}

sequelize.authenticate()
    .then(() => User.findOne({ where: { email } }))
    .then(user => {
        if (!user) {
            console.error(`No user found for ${email}.`);
            process.exitCode = 1;
            return null;
        }

        if (user.role === 'admin' && user.status === 'active') {
            console.log(`${email} is already an active admin.`);
            return null;
        }

        return user.update({ role: 'admin', status: 'active' })
            .then(() => {
                console.log(`${email} has been promoted to admin.`);
            });
    })
    .catch(error => {
        console.error(error.message || error);
        process.exitCode = 1;
    })
    .finally(() => sequelize.close());