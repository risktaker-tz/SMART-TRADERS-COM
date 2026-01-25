import './app-logo.scss';

export const AppLogo = () => {
    return (
        <div className='app-header__logo'>
            <img 
                src='/custom-logos/128X128-TST.png' 
                alt='The smart Traders logo' 
                className='app-header__logo-image'
            />
        </div>
    );
};
