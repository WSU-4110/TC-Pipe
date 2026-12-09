// ===================== REGISTRATION VALIDATOR ===================== //

export class RegistrationValidator {
    static REQUIRED = ['firstname', 'lastname', 'username', 'email', 'password'];

    missingFields(form = {}) {
        return RegistrationValidator.REQUIRED.filter(
            field => form[field] == null || String(form[field]).trim() === ''
        );
    }

    isValidEmail(email) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '');
    }

    isStrongPassword(password) {
        return /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/.test(password || '');
    }


    isValidPhone(phone) {
        if (!phone || !phone.trim()) return true;
        return /^\+?[1-9]\d{1,14}$/.test(phone.trim());
    }


    isValidLinkedIn(url) {
        if (!url || !url.trim()) return true;
        return /^(https?:\/\/)?(www\.)?linkedin\.com\/.*$/.test(url.trim());
    }

    buildPayload(form = {}) {
        const clean = value =>
            typeof value === 'string' && value.trim() !== '' ? value.trim() : null;

        return {
            username:           clean(form.username),
            password:           form.password ?? null,
            email:              clean(form.email),
            firstname:          clean(form.firstname),
            lastname:           clean(form.lastname),
            phoneNumber:        clean(form.phoneNumber),
            linkedIn:           clean(form.linkedIn),
            brokerageORcompany: clean(form.brokerageORcompany),
            titleORrole:        clean(form.titleORrole),
        };
    }


    validate(form = {}) {
        const missing = this.missingFields(form);
        if (missing.length > 0)                 return 'Please fill in: ' + missing.join(', ');
        if (!this.isValidEmail(form.email))     return 'Please enter a valid email address.';
        if (!this.isStrongPassword(form.password))
            return 'Password must be at least 8 characters and include an uppercase letter, a lowercase letter, a number and one of @$!%*?&';
        if (!this.isValidPhone(form.phoneNumber)) return 'Phone number should be digits only, like +15551234567.';
        if (!this.isValidLinkedIn(form.linkedIn)) return 'LinkedIn should be a linkedin.com link.';
        return null;
    }
}
