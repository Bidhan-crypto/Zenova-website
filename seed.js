const mongoose = require('mongoose');
const Anime = require('./models/animeModel');

const mongoURI = process.env.MONGODB_URI || 'mongodb://localhost:27017/ZenovaTV';

mongoose.connect(mongoURI, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
})
.then(() => {
  console.log('MongoDB connected for seeding');
  
  // Check if Firefly Wedding already exists
  return Anime.findOne({ animeId: 'firefly-wedding' });
})
.then(existing => {
  if (existing) {
    console.log('Firefly Wedding already exists in the catalogue');
    mongoose.connection.close();
    return;
  }
  
  // Create Firefly Wedding anime entry
  const fireflyWedding = new Anime({
    animeId: 'firefly-wedding',
    name: 'Firefly Wedding',
    japaneseTitle: 'Hotaru no Yomeiri',
    season: 1,
    studio: 'David Production',
    totalEpisodes: 10,
    originalAudio: 'Japanese',
    language: 'Japanese',
    hindiRestricted: false,  // Not Hindi-only restricted
    discoveryStatus: 'approved',
    episodes: [
      // Episode 1
      {
        episodeNumber: 1,
        title: 'Episode 1',
        status: 'approved',
        copyrightPermission: 'authorized',
        language: 'Japanese',
        titleAvailable: true
      },
      // Episode 2
      {
        episodeNumber: 2,
        title: 'Episode 2',
        status: 'approved',
        copyrightPermission: 'authorized',
        language: 'Japanese',
        titleAvailable: true
      },
      // Episode 3
      {
        episodeNumber: 3,
        title: 'Episode 3',
        status: 'approved',
        copyrightPermission: 'authorized',
        language: 'Japanese',
        titleAvailable: true
      },
      // Episode 4
      {
        episodeNumber: 4,
        title: 'Episode 4',
        status: 'approved',
        copyrightPermission: 'authorized',
        language: 'Japanese',
        titleAvailable: true
      },
      // Episode 5
      {
        episodeNumber: 5,
        title: 'Episode 5',
        status: 'approved',
        copyrightPermission: 'authorized',
        language: 'Japanese',
        titleAvailable: true
      },
      // Episode 6
      {
        episodeNumber: 6,
        title: 'Episode 6',
        status: 'approved',
        copyrightPermission: 'authorized',
        language: 'Japanese',
        titleAvailable: true
      },
      // Episode 7
      {
        episodeNumber: 7,
        title: 'Episode 7',
        status: 'approved',
        copyrightPermission: 'authorized',
        language: 'Japanese',
        titleAvailable: true
      },
      // Episode 8
      {
        episodeNumber: 8,
        title: 'Episode 8',
        status: 'approved',
        copyrightPermission: 'authorized',
        language: 'Japanese',
        titleAvailable: true
      },
      // Episode 9
      {
        episodeNumber: 9,
        title: 'Episode 9',
        status: 'approved',
        copyrightPermission: 'authorized',
        language: 'Japanese',
        titleAvailable: true
      },
      // Episode 10
      {
        episodeNumber: 10,
        title: 'Episode 10',
        status: 'approved',
        copyrightPermission: 'authorized',
        language: 'Japanese',
        titleAvailable: true
      }
    ]
  });
  
  return fireflyWedding.save();
})
.then(() => {
  console.log('Firefly Wedding added to catalogue successfully');
  mongoose.connection.close();
})
.catch(err => {
  console.error('Error adding Firefly Wedding:', err);
  mongoose.connection.close();
});