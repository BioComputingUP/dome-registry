import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import { AppModule } from 'src/app.module';
import { Review, ReviewDocument } from 'src/review/review.schema';

async function bootstrap() {
  const fieldToCheck = process.argv[2] || 'shortid';
  console.log(`Starting duplicate check for field '${fieldToCheck}' in reviews collection...`);

  const app = await NestFactory.createApplicationContext(AppModule);
  const reviewModel: mongoose.Model<ReviewDocument> = app.get(getModelToken(Review.name));

  try {
    const duplicates = await reviewModel.aggregate([
      {
        $group: {
          _id: `$${fieldToCheck}`,
          count: { $sum: 1 },
          ids: { $push: '$_id' },
        },
      },
      { $match: { count: { $gt: 1 } } },
      { $sort: { count: -1 } },
    ]);

    if (!duplicates.length) {
      console.log(`No duplicate values found for field '${fieldToCheck}'.`);
    } else {
      console.log(`Found ${duplicates.length} duplicate ${duplicates.length === 1 ? 'value' : 'values'} for field '${fieldToCheck}':`);
      for (const dup of duplicates) {
        console.log(`- value=${JSON.stringify(dup._id)} count=${dup.count} ids=${dup.ids.join(', ')}`);
      }
    }
  } catch (error) {
    console.error('Error checking duplicates:', error);
  } finally {
    await app.close();
  }
}

bootstrap();
