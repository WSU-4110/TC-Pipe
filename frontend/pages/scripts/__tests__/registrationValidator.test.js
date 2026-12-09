// ============ UNIT TESTS: RegistrationValidator (Jest) ============ //

import { RegistrationValidator } from '../registrationValidator.js';

describe('RegistrationValidator', () => {
    let validator;

    beforeEach(() => {
        validator = new RegistrationValidator();
    });

    const validForm = () => ({
        firstname: 'Levon',
        lastname: 'Trachsel',
        username: 'levon_t',
        email: 'levon@example.com',
        password: 'Secure@123',
        phoneNumber: '',
        linkedIn: '',
        brokerageORcompany: '',
        titleORrole: '',
    });

    // -------------------------------------------------------------- 
    describe('missingFields', () => {
        test('returns an empty list when every required field is filled in', () => {
            expect(validator.missingFields(validForm())).toEqual([]);
        });

        test('names the one field that is empty', () => {
            const form = { ...validForm(), email: '' };
            expect(validator.missingFields(form)).toEqual(['email']);
        });

        test('treats a field with only spaces as missing', () => {
            const form = { ...validForm(), username: '    ' };
            expect(validator.missingFields(form)).toEqual(['username']);
        });

        test('treats null and undefined fields as missing', () => {
            const form = { ...validForm(), firstname: null, lastname: undefined };
            expect(validator.missingFields(form)).toEqual(['firstname', 'lastname']);
        });

        test('lists all five required fields for an empty form', () => {
            expect(validator.missingFields({})).toEqual(['firstname', 'lastname', 'username', 'email', 'password']);
        });

        test('does not require the optional fields', () => {
            const form = { ...validForm(), phoneNumber: '', linkedIn: '', titleORrole: '' };
            expect(validator.missingFields(form)).not.toContain('phoneNumber');
            expect(validator.missingFields(form)).not.toContain('linkedIn');
        });
    });

    // -------------------------------------------------------------- 
    describe('isValidEmail', () => {
        test('accepts a normal email address', () => {
            expect(validator.isValidEmail('levon@example.com')).toBe(true);
        });

        test('accepts subdomains and dots in the name', () => {
            expect(validator.isValidEmail('first.last@mail.wayne.edu')).toBe(true);
        });

        test('rejects an address with no @', () => {
            expect(validator.isValidEmail('levonexample.com')).toBe(false);
        });

        test('rejects an address with no domain ending', () => {
            expect(validator.isValidEmail('levon@example')).toBe(false);
        });

        test('rejects an address containing a space', () => {
            expect(validator.isValidEmail('levon @example.com')).toBe(false);
        });

        test('rejects empty, null and undefined', () => {
            expect(validator.isValidEmail('')).toBe(false);
            expect(validator.isValidEmail(null)).toBe(false);
            expect(validator.isValidEmail(undefined)).toBe(false);
        });
    });

    // -------------------------------------------------------------- 
    describe('isStrongPassword', () => {
        test('accepts a password that meets every rule', () => {
            expect(validator.isStrongPassword('Secure@123')).toBe(true);
        });

        test('accepts exactly 8 characters (the minimum)', () => {
            expect(validator.isStrongPassword('Abcde@12')).toBe(true);
        });

        test('rejects 7 characters (one below the minimum)', () => {
            expect(validator.isStrongPassword('Abcd@12')).toBe(false);
        });

        test('rejects a password with no uppercase letter', () => {
            expect(validator.isStrongPassword('secure@123')).toBe(false);
        });

        test('rejects a password with no lowercase letter', () => {
            expect(validator.isStrongPassword('SECURE@123')).toBe(false);
        });

        test('rejects a password with no number', () => {
            expect(validator.isStrongPassword('Secure@abc')).toBe(false);
        });

        test('rejects a password with no special character', () => {
            expect(validator.isStrongPassword('Secure1234')).toBe(false);
        });

        test('rejects a special character that is not allowed (#)', () => {
            expect(validator.isStrongPassword('Secure#123')).toBe(false);
        });

        test('rejects empty, null and undefined', () => {
            expect(validator.isStrongPassword('')).toBe(false);
            expect(validator.isStrongPassword(null)).toBe(false);
            expect(validator.isStrongPassword(undefined)).toBe(false);
        });
    });

    // -------------------------------------------------------------- 
    describe('isValidPhone', () => {
        test('allows a blank phone number because the field is optional', () => {
            expect(validator.isValidPhone('')).toBe(true);
            expect(validator.isValidPhone(null)).toBe(true);
            expect(validator.isValidPhone('   ')).toBe(true);
        });

        test('accepts a number with a leading +', () => {
            expect(validator.isValidPhone('+15551234567')).toBe(true);
        });

        test('accepts a number without a +', () => {
            expect(validator.isValidPhone('3135551234')).toBe(true);
        });

        test('ignores spaces around the number', () => {
            expect(validator.isValidPhone('  +15551234567  ')).toBe(true);
        });

        test('rejects a number starting with 0', () => {
            expect(validator.isValidPhone('0555123456')).toBe(false);
        });

        test('rejects letters and dashes', () => {
            expect(validator.isValidPhone('555-CALL-NOW')).toBe(false);
            expect(validator.isValidPhone('313-555-1234')).toBe(false);
        });

        test('rejects a number longer than 15 digits', () => {
            expect(validator.isValidPhone('1234567890123456')).toBe(false);
        });
    });

    // -------------------------------------------------------------- 
    describe('isValidLinkedIn', () => {
        test('allows a blank link because the field is optional', () => {
            expect(validator.isValidLinkedIn('')).toBe(true);
            expect(validator.isValidLinkedIn(null)).toBe(true);
        });

        test('accepts a full https://www.linkedin.com link', () => {
            expect(validator.isValidLinkedIn('https://www.linkedin.com/in/levon')).toBe(true);
        });

        test('accepts a link without https:// or www.', () => {
            expect(validator.isValidLinkedIn('linkedin.com/in/levon')).toBe(true);
        });

        test('rejects a link to a different website', () => {
            expect(validator.isValidLinkedIn('https://facebook.com/levon')).toBe(false);
        });

        test('rejects a look-alike domain', () => {
            expect(validator.isValidLinkedIn('https://linkedin.evil.com/in/levon')).toBe(false);
        });

        test('rejects plain text that is not a link', () => {
            expect(validator.isValidLinkedIn('my linkedin')).toBe(false);
        });
    });

    // -------------------------------------------------------------- 
    describe('buildPayload', () => {
        test('trims spaces from text fields', () => {
            const payload = validator.buildPayload({ username: '  levon_t  ', email: ' levon@example.com ' });
            expect(payload.username).toBe('levon_t');
            expect(payload.email).toBe('levon@example.com');
        });

        test('turns blank optional fields into null instead of empty strings', () => {
            const payload = validator.buildPayload(validForm());
            expect(payload.phoneNumber).toBeNull();
            expect(payload.linkedIn).toBeNull();
            expect(payload.brokerageORcompany).toBeNull();
            expect(payload.titleORrole).toBeNull();
        });

        test('keeps optional fields that were filled in', () => {
            const payload = validator.buildPayload({ ...validForm(), titleORrole: 'Transaction Coordinator' });
            expect(payload.titleORrole).toBe('Transaction Coordinator');
        });

        test('never changes the password, even its spaces', () => {
            const payload = validator.buildPayload({ password: ' Secure@123 ' });
            expect(payload.password).toBe(' Secure@123 ');
        });

        test('returns exactly the nine fields the backend expects', () => {
            const payload = validator.buildPayload(validForm());
            expect(Object.keys(payload).sort()).toEqual([
                'brokerageORcompany', 'email', 'firstname', 'lastname', 'linkedIn',
                'password', 'phoneNumber', 'titleORrole', 'username',
            ]);
        });

        test('does not change the form object it was given', () => {
            const form = { ...validForm(), username: '  levon_t  ' };
            validator.buildPayload(form);
            expect(form.username).toBe('  levon_t  ');
        });

        test('handles being called with nothing', () => {
            const payload = validator.buildPayload();
            expect(payload.username).toBeNull();
            expect(payload.password).toBeNull();
        });
    });

    // -------------------------------------------------------------- 
    describe('validate', () => {
        test('returns null when the whole form is valid', () => {
            expect(validator.validate(validForm())).toBeNull();
        });

        test('reports missing fields first', () => {
            const form = { ...validForm(), firstname: '', email: 'not-an-email' };
            expect(validator.validate(form)).toBe('Please fill in: firstname');
        });

        test('reports a bad email', () => {
            expect(validator.validate({ ...validForm(), email: 'levon@' })).toMatch(/valid email/);
        });

        test('reports a weak password', () => {
            expect(validator.validate({ ...validForm(), password: 'password' })).toMatch(/^Password must/);
        });

        test('reports a bad phone number', () => {
            expect(validator.validate({ ...validForm(), phoneNumber: 'abc' })).toMatch(/Phone number/);
        });

        test('reports a bad LinkedIn link', () => {
            expect(validator.validate({ ...validForm(), linkedIn: 'twitter.com/levon' })).toMatch(/LinkedIn/);
        });
    });
});
